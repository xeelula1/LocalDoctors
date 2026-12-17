import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import appointmentsRoutes from '../src/appointments/appointments.routes';
import authRoutes from '../src/auth/auth.routes';
import { closeDatabase, getDatabase, initDatabase } from '../src/database/connection';
import { runMigrations } from '../src/database/migrations';
import {
  MAX_FILE_SIZE_BYTES,
  PayloadTooLargeError,
  readFileHeaderBytes,
  validateUploadedFileOnDisk,
} from '../src/files/file-validator';
import filesRoutes from '../src/files/files.routes';
import remindersRoutes from '../src/notifications/reminders.routes';
import { getUpcoming24hReminders } from '../src/notifications/reminders.service';
import patientsRoutes from '../src/patients/patients.routes';

const runtimeRequire = createRequire(path.join(process.cwd(), 'package.json'));
const { DatabaseSync: SqliteDatabaseSync } = runtimeRequire('node:sqlite') as {
  DatabaseSync: new (location: string) => DatabaseSync;
};

const tempDirs: string[] = [];
const originalDataDir = process.env.LOCALDOCTORS_DATA_DIR;
const originalNodeEnv = process.env.NODE_ENV;

function createTestApp() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api/auth', authRoutes);
  app.use('/api/patients', patientsRoutes);
  app.use('/api/appointments', appointmentsRoutes);
  app.use('/api/reminders', remindersRoutes);
  app.use('/api', filesRoutes);
  return app;
}

async function registerDoctor(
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

async function createPatient(
  app: express.Express,
  token: string,
  payload: { full_name: string; clinical_summary?: string }
) {
  const res = await request(app)
    .post('/api/patients')
    .set('Authorization', `Bearer ${token}`)
    .send(payload);
  expect(res.status).toBe(201);
  return Number(res.body.patient.id);
}

describe('MOD-08 — Recordatorios Hoy/Mañana, Archivos 200 MB, Notas 10k y Descarga Diagnóstico', () => {
  let dataDir = '';

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localdoctors-mod08-'));
    tempDirs.push(dataDir);
    process.env.LOCALDOCTORS_DATA_DIR = dataDir;
    process.env.NODE_ENV = 'test';
    initDatabase(path.join(dataDir, 'localdoctors.db'), null);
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

  it('1. Recordatorios calendario: incluye Hoy y Mañana (23:30 local >24h) con tzOffsetMinutes y excluye pasado mañana', async () => {
    const app = createTestApp();
    const doc = await registerDoctor(app, {
      first_name: 'Sofía',
      last_name: 'Medina',
      role_title: 'Cardióloga',
      email: 'sofia.mod08@localdoctors.test',
      username: 'dr.sofia08',
    });
    const patientId = await createPatient(app, doc.token, { full_name: 'Mateo Álvarez' });

    // Reloj fijo: 2026-06-15 09:00 local en UTC-5 (tzOffsetMinutes = 300) -> 14:00:00Z
    const fixedNow = new Date('2026-06-15T14:00:00.000Z');
    const tzOffsetMinutes = 300;

    // Hoy 18:00 local (2026-06-15T23:00:00.000Z)
    const todayAppt = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${doc.token}`)
      .send({
        patient_id: patientId,
        date_time: '2026-06-15T18:00:00-05:00',
        reason: 'Control de hoy',
      });
    expect(todayAppt.status).toBe(201);

    // Mañana 23:30 local (38.5h después de now=09:00)
    const tomorrowLateAppt = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${doc.token}`)
      .send({
        patient_id: patientId,
        date_time: '2026-06-16T23:30:00-05:00',
        reason: 'Control nocturno mañana',
      });
    expect(tomorrowLateAppt.status).toBe(201);

    // Pasado mañana 00:15 local (fuera de ventana)
    const dayAfterAppt = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${doc.token}`)
      .send({
        patient_id: patientId,
        date_time: '2026-06-17T00:15:00-05:00',
        reason: 'Control pasado mañana',
      });
    expect(dayAfterAppt.status).toBe(201);

    const reminders = getUpcoming24hReminders(getDatabase(), doc.doctorId, fixedNow, tzOffsetMinutes);
    expect(reminders).toHaveLength(2);
    expect(reminders[0]).toMatchObject({
      appointment_id: todayAppt.body.appointment.id,
      day_label: 'Hoy',
      reason: 'Control de hoy',
    });
    expect(reminders[1]).toMatchObject({
      appointment_id: tomorrowLateAppt.body.appointment.id,
      day_label: 'Mañana',
      reason: 'Control nocturno mañana',
    });

    // Validación de query tzOffsetMinutes en endpoint HTTP
    const badTzRes = await request(app)
      .get('/api/reminders?tzOffsetMinutes=9999')
      .set('Authorization', `Bearer ${doc.token}`);
    expect(badTzRes.status).toBe(400);

    const invalidTzStrRes = await request(app)
      .get('/api/reminders?tzOffsetMinutes=abc')
      .set('Authorization', `Bearer ${doc.token}`);
    expect(invalidTzStrRes.status).toBe(400);

    const okTzRes = await request(app)
      .get('/api/reminders?tzOffsetMinutes=300')
      .set('Authorization', `Bearer ${doc.token}`);
    expect(okTzRes.status).toBe(200);
    expect(Array.isArray(okTzRes.body.reminders)).toBe(true);
  });

  it('2. Subida con diskStorage limpia tmp/, lee solo 16 bytes, rechaza sparse >200 MB y migración 003 permite 100 MB', async () => {
    const app = createTestApp();
    const doc = await registerDoctor(app, {
      first_name: 'Andrés',
      last_name: 'Rojas',
      role_title: 'Internista',
      email: 'andres.mod08@localdoctors.test',
      username: 'dr.andres08',
    });
    const patientId = await createPatient(app, doc.token, { full_name: 'Clara Núñez' });

    const validPdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'utf8');
    const uploadRes = await request(app)
      .post(`/api/patients/${patientId}/files`)
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', validPdf, { filename: 'estudios.pdf', contentType: 'application/pdf' });
    expect(uploadRes.status).toBe(201);

    const tmpDir = path.join(dataDir, 'tmp');
    expect(fs.existsSync(tmpDir)).toBe(true);
    expect(fs.readdirSync(tmpDir)).toHaveLength(0);

    // Subida inválida también debe limpiar el temporal de tmp/
    const badRes = await request(app)
      .post(`/api/patients/${patientId}/files`)
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', Buffer.from('NO-ES-PDF-VALIDO', 'utf8'), {
        filename: 'spoof.pdf',
        contentType: 'application/pdf',
      });
    expect(badRes.status).toBe(400);
    expect(fs.readdirSync(tmpDir)).toHaveLength(0);

    // readFileHeaderBytes lee <= 16 bytes desde disco
    const storedFullPath = path.join(dataDir, 'storage', uploadRes.body.file.relative_path);
    const header = readFileHeaderBytes(storedFullPath, 16);
    expect(header.length).toBeLessThanOrEqual(16);
    expect(header.subarray(0, 4).toString('ascii')).toBe('%PDF');

    // Archivo sparse de 200 MB + 1 byte -> PayloadTooLargeError (413) sin cargar 200 MB en RAM
    const sparseOverPath = path.join(dataDir, 'sparse-200mb-plus-1.pdf');
    fs.writeFileSync(sparseOverPath, '%PDF-1.4\n', 'utf8');
    fs.truncateSync(sparseOverPath, MAX_FILE_SIZE_BYTES + 1);
    expect(() =>
      validateUploadedFileOnDisk(
        sparseOverPath,
        'enorme.pdf',
        MAX_FILE_SIZE_BYTES + 1,
        'application/pdf'
      )
    ).toThrow(PayloadTooLargeError);

    // Verifica esquema 003_localdoctors_v2_1: tablas nuevas y size_bytes = 100 MB permitido
    const db = getDatabase();
    const migrations = db
      .prepare('SELECT version FROM schema_migrations ORDER BY version ASC')
      .all() as Array<{ version: string }>;
    expect(migrations.map((m) => m.version)).toContain('003_localdoctors_v2_1');

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>;
    const tableNames = new Set(tables.map((t) => t.name));
    expect(tableNames.has('recipe_templates')).toBe(true);
    expect(tableNames.has('patient_recipes')).toBe(true);

    const hundredMb = 100 * 1024 * 1024;
    const insert100Mb = db
      .prepare(
        `INSERT INTO patient_files (
          patient_id, doctor_id, original_name, stored_name, relative_path,
          mime_type, extension, size_bytes, file_date
        ) VALUES (?, ?, 'tac.pdf', 'tac.pdf', 'doctors/1/patients/1/tac.pdf', 'application/pdf', '.pdf', ?, '2026-06-15')`
      )
      .run(patientId, doc.doctorId, hundredMb);
    expect(Number(insert100Mb.changes)).toBe(1);

    // Verifica actualización idempotente desde una BD v2.0.0 previa (con CHECK 25 MB)
    const v2DbPath = path.join(dataDir, 'legacy-v2.db');
    const v2Db = new SqliteDatabaseSync(v2DbPath);
    v2Db.exec(`
      CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, username TEXT, password_hash TEXT NOT NULL, role TEXT NOT NULL, name TEXT NOT NULL, first_name TEXT, last_name TEXT, role_title TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE patients (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, full_name TEXT NOT NULL, email TEXT, phone TEXT, date_of_birth TEXT, gender TEXT, blood_type TEXT, allergies TEXT, emergency_contact TEXT, emergency_phone TEXT, clinical_summary TEXT, assigned_doctor_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT);
      CREATE TABLE appointments (id INTEGER PRIMARY KEY AUTOINCREMENT, patient_id INTEGER NOT NULL REFERENCES patients(id), doctor_id INTEGER NOT NULL REFERENCES users(id), date_time TEXT NOT NULL, duration_minutes INTEGER NOT NULL DEFAULT 30, status TEXT NOT NULL DEFAULT 'scheduled', reason TEXT NOT NULL, notes TEXT, reminder_dismissed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT);
      CREATE TABLE patient_files (id INTEGER PRIMARY KEY AUTOINCREMENT, patient_id INTEGER NOT NULL REFERENCES patients(id), doctor_id INTEGER NOT NULL REFERENCES users(id), original_name TEXT NOT NULL, stored_name TEXT NOT NULL, relative_path TEXT NOT NULL, mime_type TEXT NOT NULL, extension TEXT NOT NULL, size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 26214400), file_date TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE doctor_guides (id INTEGER PRIMARY KEY AUTOINCREMENT, doctor_id INTEGER NOT NULL REFERENCES users(id), title TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'General', original_name TEXT NOT NULL, stored_name TEXT NOT NULL, relative_path TEXT NOT NULL, mime_type TEXT NOT NULL, extension TEXT NOT NULL, size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 26214400), file_date TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      INSERT INTO schema_migrations (version) VALUES ('002_localdoctors_v2');
    `);
    const upgradeResult = runMigrations(v2Db, v2DbPath);
    expect(upgradeResult.applied).toBe(true);
    expect(upgradeResult.appliedVersions).toEqual(['003_localdoctors_v2_1']);
    const secondUpgrade = runMigrations(v2Db, v2DbPath);
    expect(secondUpgrade.applied).toBe(false);
    v2Db.close();
  });

  it('3. clinical_summary y notes aceptan exactamente 10,000 caracteres (201/200) y rechazan 10,001 (400)', async () => {
    const app = createTestApp();
    const doc = await registerDoctor(app, {
      first_name: 'Valeria',
      last_name: 'Soto',
      role_title: 'Neuróloga',
      email: 'valeria.mod08@localdoctors.test',
      username: 'dr.valeria08',
    });

    const okText = 'A'.repeat(10_000);
    const tooLongText = 'A'.repeat(10_001);

    const createPatientOk = await request(app)
      .post('/api/patients')
      .set('Authorization', `Bearer ${doc.token}`)
      .send({ full_name: 'Paciente Largo', clinical_summary: okText });
    expect(createPatientOk.status).toBe(201);
    expect(createPatientOk.body.patient.clinical_summary).toHaveLength(10_000);
    const patientId = Number(createPatientOk.body.patient.id);

    const createPatientFail = await request(app)
      .post('/api/patients')
      .set('Authorization', `Bearer ${doc.token}`)
      .send({ full_name: 'Paciente Exceso', clinical_summary: tooLongText });
    expect(createPatientFail.status).toBe(400);

    const patchPatientFail = await request(app)
      .patch(`/api/patients/${patientId}`)
      .set('Authorization', `Bearer ${doc.token}`)
      .send({ clinical_summary: tooLongText });
    expect(patchPatientFail.status).toBe(400);

    const patchPatientOk = await request(app)
      .patch(`/api/patients/${patientId}`)
      .set('Authorization', `Bearer ${doc.token}`)
      .send({ clinical_summary: 'B'.repeat(10_000) });
    expect(patchPatientOk.status).toBe(200);

    const dateTime = new Date(Date.now() + 3_600_000).toISOString();
    const createApptFail = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${doc.token}`)
      .send({
        patient_id: patientId,
        date_time: dateTime,
        reason: 'Evaluación',
        notes: tooLongText,
      });
    expect(createApptFail.status).toBe(400);

    const createApptOk = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${doc.token}`)
      .send({
        patient_id: patientId,
        date_time: dateTime,
        reason: 'Evaluación extensa',
        notes: okText,
      });
    expect(createApptOk.status).toBe(201);
    const apptId = Number(createApptOk.body.appointment.id);

    const patchApptFail = await request(app)
      .patch(`/api/appointments/${apptId}`)
      .set('Authorization', `Bearer ${doc.token}`)
      .send({ notes: tooLongText });
    expect(patchApptFail.status).toBe(400);

    const patchApptOk = await request(app)
      .patch(`/api/appointments/${apptId}`)
      .set('Authorization', `Bearer ${doc.token}`)
      .send({ notes: 'C'.repeat(10_000) });
    expect(patchApptOk.status).toBe(200);
    expect(patchApptOk.body.appointment.notes).toHaveLength(10_000);
  });

  it('4. GET /api/patients/:id/diagnosis/download genera PDF/TXT, rechaza vacío (400 EMPTY_DIAGNOSIS) y aísla por doctor (404)', async () => {
    const app = createTestApp();
    const docA = await registerDoctor(app, {
      first_name: 'Elena',
      last_name: 'García',
      role_title: 'Médica General',
      email: 'elena.diag08@localdoctors.test',
      username: 'dr.elena08',
    });
    const docB = await registerDoctor(app, {
      first_name: 'Carlos',
      last_name: 'Méndez',
      role_title: 'Pediatra',
      email: 'carlos.diag08@localdoctors.test',
      username: 'dr.carlos08',
    });

    const emptyPatientId = await createPatient(app, docA.token, {
      full_name: 'Paciente Sin Diagnóstico',
    });
    const emptyRes = await request(app)
      .get(`/api/patients/${emptyPatientId}/diagnosis/download`)
      .set('Authorization', `Bearer ${docA.token}`);
    expect(emptyRes.status).toBe(400);
    expect(emptyRes.body.code).toBe('EMPTY_DIAGNOSIS');

    const richPatientId = await createPatient(app, docA.token, {
      full_name: 'Lucía Fernández',
      clinical_summary:
        'Hipertensión arterial estadio 1 (TA ≥ 140/90 mmHg). Seguimiento mensual 🩺.',
    });

    const apptRes = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docA.token}`)
      .send({
        patient_id: richPatientId,
        date_time: '2026-06-10T10:00:00Z',
        reason: 'Control tensional',
        notes: 'Paciente refiere adherencia al tratamiento sin efectos adversos.',
      });
    expect(apptRes.status).toBe(201);

    // Descarga PDF (default)
    const pdfRes = await request(app)
      .get(`/api/patients/${richPatientId}/diagnosis/download`)
      .set('Authorization', `Bearer ${docA.token}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.headers['content-disposition']).toContain('attachment;');
    const pdfBuffer = pdfRes.body as Buffer;
    expect(pdfBuffer.subarray(0, 4).toString('ascii')).toBe('%PDF');

    const loadedPdf = await PDFDocument.load(pdfBuffer);
    expect(loadedPdf.getPageCount()).toBeGreaterThanOrEqual(1);

    // Descarga TXT
    const txtRes = await request(app)
      .get(`/api/patients/${richPatientId}/diagnosis/download?format=txt`)
      .set('Authorization', `Bearer ${docA.token}`);
    expect(txtRes.status).toBe(200);
    expect(txtRes.headers['content-type']).toContain('text/plain');
    expect(txtRes.text).toContain('Lucía Fernández');
    expect(txtRes.text).toContain('Elena García');
    expect(txtRes.text).toContain('Hipertensión arterial estadio 1');
    expect(txtRes.text).toContain('adherencia al tratamiento');
    expect(txtRes.text).toMatch(/\d{4}-\d{2}-\d{2}/);

    // Formato inválido -> 400
    const badFormatRes = await request(app)
      .get(`/api/patients/${richPatientId}/diagnosis/download?format=docx`)
      .set('Authorization', `Bearer ${docA.token}`);
    expect(badFormatRes.status).toBe(400);

    // Aislamiento entre doctores -> 404
    const crossDocRes = await request(app)
      .get(`/api/patients/${richPatientId}/diagnosis/download?format=txt`)
      .set('Authorization', `Bearer ${docB.token}`);
    expect(crossDocRes.status).toBe(404);
  });
});
