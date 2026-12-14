import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import appointmentsRoutes from '../src/appointments/appointments.routes';
import authRoutes from '../src/auth/auth.routes';
import { closeDatabase, getDatabase, initDatabase } from '../src/database/connection';
import remindersRoutes from '../src/notifications/reminders.routes';
import { getUpcoming24hReminders } from '../src/notifications/reminders.service';
import patientsRoutes from '../src/patients/patients.routes';

const tempDirs: string[] = [];
const originalDataDir = process.env.LOCALDOCTORS_DATA_DIR;
const originalNodeEnv = process.env.NODE_ENV;

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use('/api/patients', patientsRoutes);
  app.use('/api/appointments', appointmentsRoutes);
  app.use('/api/reminders', remindersRoutes);
  return app;
}

async function registerTestDoctor(
  app: express.Express,
  seed: {
    first_name: string;
    last_name: string;
    role_title: string;
    email: string;
    username: string;
  }
) {
  const res = await request(app).post('/api/auth/register').send({
    ...seed,
    password: 'Password123!',
  });
  expect(res.status).toBe(201);
  return {
    token: res.body.token as string,
    doctorId: Number(res.body.doctor.id),
  };
}

async function createTestPatient(
  app: express.Express,
  token: string,
  payload: {
    full_name: string;
    blood_type?: string;
    allergies?: string;
  }
) {
  const res = await request(app)
    .post('/api/patients')
    .set('Authorization', `Bearer ${token}`)
    .send(payload);
  expect(res.status).toBe(201);
  return Number(res.body.patient.id);
}

describe('MOD-04 — Consultas Pendientes, Notas Editables y Recordatorios 24h', () => {
  beforeEach(() => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localdoctors-mod04-'));
    tempDirs.push(tempDir);
    process.env.LOCALDOCTORS_DATA_DIR = tempDir;
    process.env.NODE_ENV = 'test';
    initDatabase(':memory:', null);
  });

  afterEach(() => {
    closeDatabase();
    if (originalDataDir === undefined) {
      delete process.env.LOCALDOCTORS_DATA_DIR;
    } else {
      process.env.LOCALDOCTORS_DATA_DIR = originalDataDir;
    }
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir && fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('crea cita con nota inicial y permite editar notas antes y después de completar', async () => {
    const app = createTestApp();
    const doc = await registerTestDoctor(app, {
      first_name: 'Elena',
      last_name: 'Mendoza',
      role_title: 'Cardióloga',
      email: 'elena@localdoctors.test',
      username: 'elena.mendoza',
    });

    const patientId = await createTestPatient(app, doc.token, {
      full_name: 'Carlos Ruiz',
      blood_type: 'O+',
      allergies: 'Penicilina',
    });

    const scheduledAt = new Date(Date.now() + 4 * 3_600_000).toISOString();

    const createRes = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${doc.token}`)
      .send({
        patient_id: patientId,
        date_time: scheduledAt,
        duration_minutes: 45,
        reason: 'Control de presión arterial',
        notes: 'Nota previa a la consulta',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.appointment).toMatchObject({
      patient_id: patientId,
      patient_name: 'Carlos Ruiz',
      patient_blood_type: 'O+',
      patient_allergies: 'Penicilina',
      doctor_id: doc.doctorId,
      date_time: scheduledAt,
      duration_minutes: 45,
      status: 'scheduled',
      reason: 'Control de presión arterial',
      notes: 'Nota previa a la consulta',
      reminder_dismissed: 0,
      updated_at: null,
    });

    const appointmentId = Number(createRes.body.appointment.id);

    const completeRes = await request(app)
      .patch(`/api/appointments/${appointmentId}`)
      .set('Authorization', `Bearer ${doc.token}`)
      .send({
        status: 'completed',
        notes: 'Diagnóstico inicial registrado',
      });

    expect(completeRes.status).toBe(200);
    expect(completeRes.body.appointment.status).toBe('completed');
    expect(completeRes.body.appointment.notes).toBe('Diagnóstico inicial registrado');
    expect(completeRes.body.appointment.updated_at).toBeTruthy();

    const postEditRes = await request(app)
      .patch(`/api/appointments/${appointmentId}`)
      .set('Authorization', `Bearer ${doc.token}`)
      .send({
        notes: 'Nota actualizada post-consulta con ajuste de medicación',
      });

    expect(postEditRes.status).toBe(200);
    expect(postEditRes.body.appointment.status).toBe('completed');
    expect(postEditRes.body.appointment.notes).toBe(
      'Nota actualizada post-consulta con ajuste de medicación'
    );
  });

  it('rechaza citas para pacientes de otro doctor (404), soft-deleted (404) o fechas inválidas (400)', async () => {
    const app = createTestApp();
    const docA = await registerTestDoctor(app, {
      first_name: 'Ana',
      last_name: 'Vega',
      role_title: 'Pediatra',
      email: 'ana@localdoctors.test',
      username: 'ana.vega',
    });
    const docB = await registerTestDoctor(app, {
      first_name: 'Luis',
      last_name: 'Paz',
      role_title: 'Internista',
      email: 'luis@localdoctors.test',
      username: 'luis.paz',
    });

    const patientA = await createTestPatient(app, docA.token, {
      full_name: 'Sofía Castro',
    });
    const deletedPatientB = await createTestPatient(app, docB.token, {
      full_name: 'Mario León',
    });
    const delRes = await request(app)
      .delete(`/api/patients/${deletedPatientB}`)
      .set('Authorization', `Bearer ${docB.token}`);
    expect(delRes.status).toBe(200);

    const validDate = new Date(Date.now() + 2 * 3_600_000).toISOString();

    const crossDoctorRes = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docB.token}`)
      .send({
        patient_id: patientA,
        date_time: validDate,
        reason: 'Intento cruzado',
      });
    expect(crossDoctorRes.status).toBe(404);

    const deletedPatientRes = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docB.token}`)
      .send({
        patient_id: deletedPatientB,
        date_time: validDate,
        reason: 'Paciente archivado',
      });
    expect(deletedPatientRes.status).toBe(404);

    const invalidDateRes = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docA.token}`)
      .send({
        patient_id: patientA,
        date_time: 'no-es-una-fecha',
        reason: 'Fecha mala',
      });
    expect(invalidDateRes.status).toBe(400);

    const rolloverDateRes = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docA.token}`)
      .send({
        patient_id: patientA,
        date_time: '2026-02-30T10:00:00Z',
        reason: 'Día inexistente',
      });
    expect(rolloverDateRes.status).toBe(400);

    const createdForA = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docA.token}`)
      .send({
        patient_id: patientA,
        date_time: validDate,
        reason: 'Control regular',
      });
    expect(createdForA.status).toBe(201);

    const crossPatchRes = await request(app)
      .patch(`/api/appointments/${createdForA.body.appointment.id}`)
      .set('Authorization', `Bearer ${docB.token}`)
      .send({ notes: 'Intento no autorizado' });
    expect(crossPatchRes.status).toBe(404);
  });

  it('filtra consultas por scope (pending, history, all) y patientId con aislamiento por doctor', async () => {
    const app = createTestApp();
    const docA = await registerTestDoctor(app, {
      first_name: 'Clara',
      last_name: 'Solís',
      role_title: 'Médico General',
      email: 'clara@localdoctors.test',
      username: 'clara.solis',
    });
    const docB = await registerTestDoctor(app, {
      first_name: 'Pedro',
      last_name: 'Ríos',
      role_title: 'Dermatólogo',
      email: 'pedro@localdoctors.test',
      username: 'pedro.rios',
    });

    const p1 = await createTestPatient(app, docA.token, { full_name: 'Paciente Uno' });
    const p2 = await createTestPatient(app, docA.token, { full_name: 'Paciente Dos' });
    const pB = await createTestPatient(app, docB.token, { full_name: 'Paciente Ajeno' });

    const t1 = new Date(Date.now() + 3_600_000).toISOString();
    const t2 = new Date(Date.now() + 7_200_000).toISOString();
    const t3 = new Date(Date.now() - 7_200_000).toISOString();

    await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docA.token}`)
      .send({ patient_id: p1, date_time: t1, reason: 'Pendiente uno', status: 'scheduled' });

    const appt2 = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docA.token}`)
      .send({ patient_id: p2, date_time: t2, reason: 'Completada dos', status: 'confirmed' });
    await request(app)
      .patch(`/api/appointments/${appt2.body.appointment.id}`)
      .set('Authorization', `Bearer ${docA.token}`)
      .send({ status: 'completed' });

    await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docB.token}`)
      .send({ patient_id: pB, date_time: t3, reason: 'Cita de otro doctor' });

    const pendingRes = await request(app)
      .get('/api/appointments?scope=pending')
      .set('Authorization', `Bearer ${docA.token}`);
    expect(pendingRes.status).toBe(200);
    expect(pendingRes.body.appointments).toHaveLength(1);
    expect(pendingRes.body.appointments[0].reason).toBe('Pendiente uno');

    const historyRes = await request(app)
      .get('/api/appointments?scope=history')
      .set('Authorization', `Bearer ${docA.token}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.appointments).toHaveLength(1);
    expect(historyRes.body.appointments[0].reason).toBe('Completada dos');

    const byPatientRes = await request(app)
      .get(`/api/appointments?scope=all&patientId=${p1}`)
      .set('Authorization', `Bearer ${docA.token}`);
    expect(byPatientRes.status).toBe(200);
    expect(byPatientRes.body.appointments).toHaveLength(1);
    expect(byPatientRes.body.appointments[0].patient_id).toBe(p1);

    const invalidScopeRes = await request(app)
      .get('/api/appointments?scope=invalid')
      .set('Authorization', `Bearer ${docA.token}`);
    expect(invalidScopeRes.status).toBe(400);
  });

  it('muestra solo recordatorios en ventana estricta 0..24h y permite dismiss', async () => {
    const app = createTestApp();
    const docA = await registerTestDoctor(app, {
      first_name: 'Nora',
      last_name: 'Campos',
      role_title: 'Neuróloga',
      email: 'nora@localdoctors.test',
      username: 'nora.campos',
    });
    const docB = await registerTestDoctor(app, {
      first_name: 'Hugo',
      last_name: 'Navarro',
      role_title: 'Traumatólogo',
      email: 'hugo@localdoctors.test',
      username: 'hugo.navarro',
    });

    const patientA = await createTestPatient(app, docA.token, { full_name: 'Lucía Morales' });
    const patientB = await createTestPatient(app, docB.token, { full_name: 'Tomás Paredes' });

    const nowMs = Date.now();
    const in6h = new Date(nowMs + 6 * 3_600_000).toISOString();
    const in30h = new Date(nowMs + 30 * 3_600_000).toISOString();
    const past1h = new Date(nowMs - 1 * 3_600_000).toISOString();

    const r6h = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docA.token}`)
      .send({
        patient_id: patientA,
        date_time: in6h,
        reason: 'Evaluación neurológica',
        status: 'confirmed',
      });
    expect(r6h.status).toBe(201);
    const appt6hId = Number(r6h.body.appointment.id);

    await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docA.token}`)
      .send({ patient_id: patientA, date_time: in30h, reason: 'Cita lejana (+30h)' });

    await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docA.token}`)
      .send({ patient_id: patientA, date_time: past1h, reason: 'Cita pasada (-1h)' });

    await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docB.token}`)
      .send({ patient_id: patientB, date_time: in6h, reason: 'Cita de otro doctor' });

    // Verifica frontera exacta en servicio con reloj fijo
    const fixedNow = new Date(nowMs);
    const serviceReminders = getUpcoming24hReminders(getDatabase(), docA.doctorId, fixedNow);
    expect(serviceReminders).toHaveLength(1);
    expect(serviceReminders[0]).toMatchObject({
      appointment_id: appt6hId,
      patient_id: patientA,
      patient_name: 'Lucía Morales',
      date_time: in6h,
      reason: 'Evaluación neurológica',
      hours_remaining: 6,
    });

    const remindersRes = await request(app)
      .get('/api/reminders')
      .set('Authorization', `Bearer ${docA.token}`);
    expect(remindersRes.status).toBe(200);
    expect(remindersRes.body.reminders).toHaveLength(1);
    expect(remindersRes.body.reminders[0].appointment_id).toBe(appt6hId);

    const crossDismiss = await request(app)
      .post(`/api/reminders/${appt6hId}/dismiss`)
      .set('Authorization', `Bearer ${docB.token}`);
    expect(crossDismiss.status).toBe(404);

    const dismissRes = await request(app)
      .post(`/api/reminders/${appt6hId}/dismiss`)
      .set('Authorization', `Bearer ${docA.token}`);
    expect(dismissRes.status).toBe(200);
    expect(dismissRes.body).toEqual({ dismissed: true });

    const afterDismissRes = await request(app)
      .get('/api/reminders')
      .set('Authorization', `Bearer ${docA.token}`);
    expect(afterDismissRes.status).toBe(200);
    expect(afterDismissRes.body.reminders).toHaveLength(0);

    const unauthRes = await request(app).get('/api/reminders');
    expect(unauthRes.status).toBe(401);
  });
});
