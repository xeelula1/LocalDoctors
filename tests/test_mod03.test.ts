import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import authRoutes from '../src/auth/auth.routes';
import { closeDatabase, getDatabase, initDatabase } from '../src/database/connection';
import patientsRoutes from '../src/patients/patients.routes';

const tempDirs: string[] = [];
const originalDataDir = process.env.LOCALDOCTORS_DATA_DIR;
const originalNodeEnv = process.env.NODE_ENV;

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use('/api/patients', patientsRoutes);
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

describe('MOD-03 — Gestión de Pacientes (Sin Usuario) y Buscador por Nombre', () => {
  beforeEach(() => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localdoctors-mod03-'));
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

  it('1. Doctor A crea paciente sin usuario (user_id IS NULL), lo edita con PATCH y lo busca con ?q=', async () => {
    const app = createTestApp();
    const doctorA = await registerTestDoctor(app, {
      first_name: 'Elena',
      last_name: 'Ríos',
      role_title: 'Cardiología',
      email: 'elena.rios@localdoctors.test',
      username: 'dra.elena',
    });

    const usersBefore = getDatabase()
      .prepare('SELECT COUNT(*) AS total FROM users')
      .get() as { total: number };

    const createRes = await request(app)
      .post('/api/patients')
      .set('Authorization', `Bearer ${doctorA.token}`)
      .send({
        full_name: 'Lucía Fernández',
        date_of_birth: '1990-05-14',
        gender: 'Femenino',
        blood_type: 'O+',
        allergies: 'Penicilina',
        email: '',
        phone: '+52 55 1234 5678',
        emergency_contact: 'Marco Fernández',
        emergency_phone: '+52 55 8765 4321',
        clinical_summary: 'Hipertensión leve en seguimiento.',
        user_id: 999,
        assigned_doctor_id: 999,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.patient).toMatchObject({
      full_name: 'Lucía Fernández',
      date_of_birth: '1990-05-14',
      gender: 'Femenino',
      blood_type: 'O+',
      allergies: 'Penicilina',
      email: null,
      phone: '+52 55 1234 5678',
      emergency_contact: 'Marco Fernández',
      emergency_phone: '+52 55 8765 4321',
      clinical_summary: 'Hipertensión leve en seguimiento.',
      appointments_count: 0,
      files_count: 0,
      last_appointment_at: null,
      last_appointment_reason: null,
      next_appointment_at: null,
    });

    const patientId = Number(createRes.body.patient.id);

    const dbRow = getDatabase()
      .prepare('SELECT user_id, assigned_doctor_id FROM patients WHERE id = ?')
      .get(patientId) as { user_id: number | null; assigned_doctor_id: number };
    expect(dbRow.user_id).toBeNull();
    expect(dbRow.assigned_doctor_id).toBe(doctorA.doctorId);

    const usersAfter = getDatabase()
      .prepare('SELECT COUNT(*) AS total FROM users')
      .get() as { total: number };
    expect(usersAfter.total).toBe(usersBefore.total);

    await request(app)
      .post('/api/patients')
      .set('Authorization', `Bearer ${doctorA.token}`)
      .send({ full_name: 'Roberto Gómez' });

    const patchRes = await request(app)
      .patch(`/api/patients/${patientId}`)
      .set('Authorization', `Bearer ${doctorA.token}`)
      .send({
        full_name: 'Lucía Fernández Mendoza',
        email: 'lucia.fm@correo.test',
        clinical_summary: 'Control estable.',
      });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.patient.full_name).toBe('Lucía Fernández Mendoza');
    expect(patchRes.body.patient.email).toBe('lucia.fm@correo.test');
    expect(patchRes.body.patient.clinical_summary).toBe('Control estable.');

    const searchRes = await request(app)
      .get('/api/patients?q=mendoza')
      .set('Authorization', `Bearer ${doctorA.token}`);

    expect(searchRes.status).toBe(200);
    expect(searchRes.body.patients).toHaveLength(1);
    expect(searchRes.body.patients[0].id).toBe(patientId);
    expect(searchRes.body.patients[0].full_name).toBe('Lucía Fernández Mendoza');
  });

  it('2. Aislamiento estricto: Doctor B no ve ni puede consultar/editar/eliminar paciente del Doctor A (404)', async () => {
    const app = createTestApp();
    const doctorA = await registerTestDoctor(app, {
      first_name: 'Elena',
      last_name: 'Ríos',
      role_title: 'Cardiología',
      email: 'elena.rios@localdoctors.test',
      username: 'dra.elena',
    });
    const doctorB = await registerTestDoctor(app, {
      first_name: 'Mateo',
      last_name: 'Vega',
      role_title: 'Pediatría',
      email: 'mateo.vega@localdoctors.test',
      username: 'dr.mateo',
    });

    const createRes = await request(app)
      .post('/api/patients')
      .set('Authorization', `Bearer ${doctorA.token}`)
      .send({ full_name: 'Paciente Privado A' });
    expect(createRes.status).toBe(201);
    const patientId = Number(createRes.body.patient.id);

    const listB = await request(app)
      .get('/api/patients')
      .set('Authorization', `Bearer ${doctorB.token}`);
    expect(listB.status).toBe(200);
    expect(listB.body.patients).toEqual([]);

    const detailB = await request(app)
      .get(`/api/patients/${patientId}`)
      .set('Authorization', `Bearer ${doctorB.token}`);
    expect(detailB.status).toBe(404);

    const patchB = await request(app)
      .patch(`/api/patients/${patientId}`)
      .set('Authorization', `Bearer ${doctorB.token}`)
      .send({ full_name: 'Intento Secuestro' });
    expect(patchB.status).toBe(404);

    const deleteB = await request(app)
      .delete(`/api/patients/${patientId}`)
      .set('Authorization', `Bearer ${doctorB.token}`);
    expect(deleteB.status).toBe(404);

    const detailA = await request(app)
      .get(`/api/patients/${patientId}`)
      .set('Authorization', `Bearer ${doctorA.token}`);
    expect(detailA.status).toBe(200);
    expect(detailA.body.patient.full_name).toBe('Paciente Privado A');
  });

  it('3. Detalle del paciente retorna última consulta, próxima cita y conteo de archivos', async () => {
    const app = createTestApp();
    const doctorA = await registerTestDoctor(app, {
      first_name: 'Sofia',
      last_name: 'Navarro',
      role_title: 'Medicina Interna',
      email: 'sofia.navarro@localdoctors.test',
      username: 'dra.sofia',
    });

    const createRes = await request(app)
      .post('/api/patients')
      .set('Authorization', `Bearer ${doctorA.token}`)
      .send({ full_name: 'Carlos Mendoza' });
    const patientId = Number(createRes.body.patient.id);

    const db = getDatabase();
    db.prepare(
      `INSERT INTO appointments (patient_id, doctor_id, date_time, duration_minutes, status, reason, notes)
       VALUES (?, ?, ?, 30, 'completed', 'Consulta inicial', 'Sin novedades')`
    ).run(patientId, doctorA.doctorId, '2024-03-10 09:00:00');

    db.prepare(
      `INSERT INTO appointments (patient_id, doctor_id, date_time, duration_minutes, status, reason, notes)
       VALUES (?, ?, ?, 45, 'completed', 'Control de presión arterial', 'Ajuste de dosis')`
    ).run(patientId, doctorA.doctorId, '2025-01-15 11:30:00');

    db.prepare(
      `INSERT INTO appointments (patient_id, doctor_id, date_time, duration_minutes, status, reason, notes)
       VALUES (?, ?, ?, 30, 'scheduled', 'Revisión anual', NULL)`
    ).run(patientId, doctorA.doctorId, '2099-06-20 10:00:00');

    db.prepare(
      `INSERT INTO patient_files (
         patient_id, doctor_id, original_name, stored_name, relative_path, mime_type, extension, size_bytes, file_date
       ) VALUES (?, ?, 'lab_enero.pdf', 'uuid-1.pdf', 'doctor_1/patient_1/uuid-1.pdf', 'application/pdf', '.pdf', 1024, '2025-01-15')`
    ).run(patientId, doctorA.doctorId);

    db.prepare(
      `INSERT INTO patient_files (
         patient_id, doctor_id, original_name, stored_name, relative_path, mime_type, extension, size_bytes, file_date
       ) VALUES (?, ?, 'rx_torax.png', 'uuid-2.png', 'doctor_1/patient_1/uuid-2.png', 'image/png', '.png', 2048, '2025-01-16')`
    ).run(patientId, doctorA.doctorId);

    const listRes = await request(app)
      .get('/api/patients')
      .set('Authorization', `Bearer ${doctorA.token}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.patients).toHaveLength(1);
    expect(listRes.body.patients[0]).toMatchObject({
      last_appointment_at: '2025-01-15 11:30:00',
      last_appointment_reason: 'Control de presión arterial',
      next_appointment_at: '2099-06-20 10:00:00',
      appointments_count: 3,
      files_count: 2,
    });

    const detailRes = await request(app)
      .get(`/api/patients/${patientId}`)
      .set('Authorization', `Bearer ${doctorA.token}`);

    expect(detailRes.status).toBe(200);
    expect(detailRes.body.patient.appointments_count).toBe(3);
    expect(detailRes.body.patient.files_count).toBe(2);
    expect(detailRes.body.patient.last_appointment_reason).toBe('Control de presión arterial');
    expect(detailRes.body.appointments).toHaveLength(3);
    expect(detailRes.body.files).toHaveLength(2);
    expect(detailRes.body.files[0].original_name).toBe('rx_torax.png');
  });

  it('4. Soft-delete oculta paciente de listado/detalle y preserva pacientes migrados con user_id', async () => {
    const app = createTestApp();
    const doctorA = await registerTestDoctor(app, {
      first_name: 'Luis',
      last_name: 'Herrera',
      role_title: 'General',
      email: 'luis.herrera@localdoctors.test',
      username: 'dr.luis',
    });

    const db = getDatabase();
    const legacyUserResult = db
      .prepare(
        `INSERT INTO users (email, password_hash, role, name)
         VALUES ('legacy.patient@healthtrack.test', 'hash', 'patient', 'Paciente Migrado')`
      )
      .run();
    const legacyUserId = Number(legacyUserResult.lastInsertRowid);

    const legacyPatientResult = db
      .prepare(
        `INSERT INTO patients (user_id, full_name, assigned_doctor_id)
         VALUES (?, 'Paciente Migrado', ?)`
      )
      .run(legacyUserId, doctorA.doctorId);
    const legacyPatientId = Number(legacyPatientResult.lastInsertRowid);

    const listRes = await request(app)
      .get('/api/patients')
      .set('Authorization', `Bearer ${doctorA.token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.patients).toHaveLength(1);
    expect(listRes.body.patients[0].id).toBe(legacyPatientId);
    expect(listRes.body.patients[0].full_name).toBe('Paciente Migrado');

    const delRes = await request(app)
      .delete(`/api/patients/${legacyPatientId}`)
      .set('Authorization', `Bearer ${doctorA.token}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body).toEqual({ deleted: true });

    const listAfterDel = await request(app)
      .get('/api/patients')
      .set('Authorization', `Bearer ${doctorA.token}`);
    expect(listAfterDel.status).toBe(200);
    expect(listAfterDel.body.patients).toEqual([]);

    const detailAfterDel = await request(app)
      .get(`/api/patients/${legacyPatientId}`)
      .set('Authorization', `Bearer ${doctorA.token}`);
    expect(detailAfterDel.status).toBe(404);
  });

  it('5. Valida entrada (400), rechaza sin token (401) y rechaza rol no-doctor (403)', async () => {
    const app = createTestApp();
    const doctorA = await registerTestDoctor(app, {
      first_name: 'Ana',
      last_name: 'Soto',
      role_title: 'Dermatología',
      email: 'ana.soto@localdoctors.test',
      username: 'dra.ana',
    });

    const unauth = await request(app).get('/api/patients');
    expect(unauth.status).toBe(401);

    const nonDoctor = await registerTestDoctor(app, {
      first_name: 'No',
      last_name: 'Doctor',
      role_title: 'General',
      email: 'no.doctor@localdoctors.test',
      username: 'nodoctor',
    });
    getDatabase()
      .prepare("UPDATE users SET role = 'patient' WHERE id = ?")
      .run(nonDoctor.doctorId);

    const forbidden = await request(app)
      .get('/api/patients')
      .set('Authorization', `Bearer ${nonDoctor.token}`);
    expect(forbidden.status).toBe(403);

    const invalidCreate = await request(app)
      .post('/api/patients')
      .set('Authorization', `Bearer ${doctorA.token}`)
      .send({
        full_name: 'A',
        date_of_birth: '2025-02-30',
        email: 'correo-malo',
      });
    expect(invalidCreate.status).toBe(400);

    const invalidId = await request(app)
      .get('/api/patients/abc')
      .set('Authorization', `Bearer ${doctorA.token}`);
    expect(invalidId.status).toBe(400);
  });
});
