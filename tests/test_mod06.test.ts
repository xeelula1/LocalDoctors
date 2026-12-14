import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { closeDatabase, getDatabase, initDatabase } from '../src/database/connection';
import { startServer } from '../src/index';

describe('MOD-06 — Ensamblaje Express, rutas v2 y flujo E2E', () => {
  const originalEnv = { ...process.env };
  let tempDir = '';
  let dbPath = '';
  let frontendDistDir = '';

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localdoctors-mod06-'));
    dbPath = path.join(tempDir, 'localdoctors.db');
    frontendDistDir = path.join(tempDir, 'public');
    fs.mkdirSync(frontendDistDir, { recursive: true });
    fs.writeFileSync(
      path.join(frontendDistDir, 'index.html'),
      '<!doctype html><html lang="es"><body>LocalDoctors SPA</body></html>',
      'utf8'
    );

    process.env.NODE_ENV = 'test';
    process.env.LOCALDOCTORS_DATA_DIR = tempDir;
    process.env.DB_PATH = dbPath;
    process.env.JWT_SECRET = 'test-secret-key-localdoctors-mod06-at-least-32-chars';

    initDatabase(dbPath, null);
  });

  afterAll(() => {
    closeDatabase();
    process.env = originalEnv;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('responde 200 en GET /api/health y 404 en rutas legacy eliminadas', async () => {
    const app = createApp({ db: getDatabase(), frontendDistDir });

    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body).toEqual({
      status: 'ok',
      app: 'LocalDoctors',
      mode: 'local',
    });

    const metricsRes = await request(app).get('/api/health-metrics');
    expect(metricsRes.status).toBe(404);

    const alertsRes = await request(app).get('/api/alerts');
    expect(alertsRes.status).toBe(404);

    const notificationsRes = await request(app).get('/api/notifications');
    expect(notificationsRes.status).toBe(404);
  });

  it('sirve la SPA desde frontendDistDir con fallback GET * excluyendo /api/*', async () => {
    const app = createApp({ db: getDatabase(), frontendDistDir });

    const rootRes = await request(app).get('/');
    expect(rootRes.status).toBe(200);
    expect(rootRes.text).toContain('LocalDoctors SPA');

    const spaRouteRes = await request(app).get('/pacientes/42');
    expect(spaRouteRes.status).toBe(200);
    expect(spaRouteRes.text).toContain('LocalDoctors SPA');

    const missingFrontendApp = createApp({
      db: getDatabase(),
      frontendDistDir: path.join(tempDir, 'missing-dist'),
    });
    const missingSpaRes = await request(missingFrontendApp).get('/pacientes');
    expect(missingSpaRes.status).toBe(404);
  });

  it('ejecuta el flujo E2E completo (register -> patient -> appointment -> upload -> zip -> search -> reminders)', async () => {
    const app = createApp({ db: getDatabase(), frontendDistDir });

    // 1. Registro del doctor
    const registerRes = await request(app).post('/api/auth/register').send({
      first_name: 'Elena',
      last_name: 'Vargas',
      role_title: 'Medicina Interna',
      email: 'elena.vargas@localdoctors.test',
      username: 'dra.vargas',
      password: 'PasswordSegura123!',
    });
    expect(registerRes.status).toBe(201);
    const token = registerRes.body.token as string;
    const doctorId = registerRes.body.doctor.id as number;
    expect(typeof token).toBe('string');

    const authHeader = { Authorization: `Bearer ${token}` };

    // 2. Crear paciente
    const patientRes = await request(app)
      .post('/api/patients')
      .set(authHeader)
      .send({
        full_name: 'Carlos Mendoza Ríos',
        date_of_birth: '1985-04-12',
        blood_type: 'O+',
        allergies: 'Penicilina',
        clinical_summary: 'Control hipertensión arterial',
      });
    expect(patientRes.status).toBe(201);
    const patientId = patientRes.body.patient.id as number;
    expect(patientId).toBeGreaterThan(0);

    // 3. Crear cita dentro de las próximas 24 horas (para activar recordatorio)
    const upcomingDate = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const appointmentRes = await request(app)
      .post('/api/appointments')
      .set(authHeader)
      .send({
        patient_id: patientId,
        date_time: upcomingDate,
        duration_minutes: 30,
        reason: 'Revisión de laboratorios',
        status: 'confirmed',
      });
    expect(appointmentRes.status).toBe(201);
    const appointmentId = appointmentRes.body.appointment.id as number;

    // 4. Subir archivo PDF válido al expediente del paciente
    const pdfPayload = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
    const uploadRes = await request(app)
      .post(`/api/patients/${patientId}/files`)
      .set(authHeader)
      .field('file_date', '2026-01-15')
      .attach('file', pdfPayload, {
        filename: 'biometria-hematica.pdf',
        contentType: 'application/pdf',
      });
    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.file.original_name).toBe('biometria-hematica.pdf');

    // 5. Descargar expediente completo en .zip
    const zipRes = await request(app)
      .get(`/api/patients/${patientId}/files/export-zip`)
      .set(authHeader)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers['content-type']).toContain('application/zip');
    const zipBuffer = zipRes.body as Buffer;
    expect(zipBuffer.subarray(0, 4).toString('binary')).toBe('PK\x03\x04');

    // 6. Buscador global
    const searchRes = await request(app)
      .get('/api/search')
      .query({ q: 'Mendoza' })
      .set(authHeader);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.patients.length).toBe(1);
    expect(searchRes.body.appointments.length).toBe(1);
    expect(searchRes.body.files.length).toBe(1);

    // 7. Recordatorios 24h y descartar
    const remindersBefore = await request(app).get('/api/reminders').set(authHeader);
    expect(remindersBefore.status).toBe(200);
    expect(remindersBefore.body.reminders).toHaveLength(1);
    expect(remindersBefore.body.reminders[0].appointment_id).toBe(appointmentId);

    const dismissRes = await request(app)
      .post(`/api/reminders/${appointmentId}/dismiss`)
      .set(authHeader);
    expect(dismissRes.status).toBe(200);
    expect(dismissRes.body).toEqual({ dismissed: true });

    const remindersAfter = await request(app).get('/api/reminders').set(authHeader);
    expect(remindersAfter.status).toBe(200);
    expect(remindersAfter.body.reminders).toHaveLength(0);

    // Verificar audit_log registrado con req.doctor.id
    const auditRow = getDatabase()
      .prepare('SELECT COUNT(*) AS total FROM audit_log WHERE user_id = ?')
      .get(doctorId) as { total: number };
    expect(Number(auditRow.total)).toBeGreaterThanOrEqual(4);
  });

  it('startServer inicia en puerto efímero y cierra servidor y SQLite limpiamente', async () => {
    const serverTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localdoctors-srv-'));
    const serverDbPath = path.join(serverTempDir, 'srv.db');
    try {
      const started = await startServer({
        port: 0,
        host: '127.0.0.1',
        dataDir: serverTempDir,
        dbPath: serverDbPath,
        frontendDistDir,
      });

      try {
        expect(started.port).toBeGreaterThan(0);
        const res = await fetch(`http://${started.host}:${started.port}/api/health`);
        expect(res.status).toBe(200);
        const json = (await res.json()) as { status: string; app: string; mode: string };
        expect(json).toEqual({ status: 'ok', app: 'LocalDoctors', mode: 'local' });
      } finally {
        await started.close();
      }
    } finally {
      // Re-initialize suite DB in case closeDatabase() reset singleton before afterAll
      initDatabase(dbPath, null);
      fs.rmSync(serverTempDir, { recursive: true, force: true });
    }
  });
});
