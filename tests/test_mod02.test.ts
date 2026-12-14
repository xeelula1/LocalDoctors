import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import authRoutes from '../src/auth/auth.routes';
import { closeDatabase, getDatabase, initDatabase } from '../src/database/connection';

const tempDirs: string[] = [];
const originalDataDir = process.env.LOCALDOCTORS_DATA_DIR;
const originalNodeEnv = process.env.NODE_ENV;

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  return app;
}

describe('MOD-02 — Autenticación Exclusiva de Doctores y Sesiones Recientes', () => {
  beforeEach(() => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localdoctors-mod02-'));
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

  it('1. Registra un doctor con 6 campos -> 201, JWT válido y aparece en recent-sessions', async () => {
    const app = createTestApp();

    const registerRes = await request(app).post('/api/auth/register').send({
      first_name: 'Elena',
      last_name: 'Ríos',
      role_title: 'Cardiología',
      email: 'Elena.Rios@LocalDoctors.test',
      username: 'dra.elena',
      password: 'PasswordSegura123',
    });

    expect(registerRes.status).toBe(201);
    expect(typeof registerRes.body.token).toBe('string');
    expect(registerRes.body.token.split('.')).toHaveLength(3);
    expect(registerRes.body.doctor).toMatchObject({
      first_name: 'Elena',
      last_name: 'Ríos',
      name: 'Elena Ríos',
      role_title: 'Cardiología',
      email: 'elena.rios@localdoctors.test',
      username: 'dra.elena',
    });
    expect(registerRes.body.doctor).not.toHaveProperty('password_hash');

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${registerRes.body.token}`);

    expect(meRes.status).toBe(200);
    expect(meRes.body.doctor.id).toBe(registerRes.body.doctor.id);
    expect(meRes.body.doctor.username).toBe('dra.elena');

    const recentRes = await request(app).get('/api/auth/recent-sessions');
    expect(recentRes.status).toBe(200);
    expect(recentRes.body.sessions).toHaveLength(1);
    expect(recentRes.body.sessions[0]).toMatchObject({
      doctor_id: registerRes.body.doctor.id,
      identifier: 'dra.elena',
      display_name: 'Elena Ríos',
      role_title: 'Cardiología',
    });

    const dupRes = await request(app).post('/api/auth/register').send({
      first_name: 'Otra',
      last_name: 'Cuenta',
      role_title: 'Pediatría',
      email: 'otra@localdoctors.test',
      username: 'DRA.ELENA',
      password: 'PasswordSegura123',
    });
    expect(dupRes.status).toBe(409);
  });

  it('2. Permite login case-insensitive por username y email, incluyendo hashes heredados $2b$', async () => {
    const app = createTestApp();
    const db = getDatabase();

    const baseHash = await bcrypt.hash('ClaveLegacy123', 10);
    const legacyB2Hash = baseHash.replace(/^\$2[ay]\$/, '$2b$');

    db.prepare(
      `INSERT INTO users (email, username, password_hash, role, name, first_name, last_name, role_title)
       VALUES (?, ?, ?, 'doctor', ?, ?, ?, ?)`
    ).run(
      'carlos.mendoza@localdoctors.test',
      'dr.mendoza',
      legacyB2Hash,
      'Carlos Mendoza',
      'Carlos',
      'Mendoza',
      'Medicina Interna'
    );

    const byUsername = await request(app).post('/api/auth/login').send({
      identifier: 'DR.MENDOZA',
      password: 'ClaveLegacy123',
    });
    expect(byUsername.status).toBe(200);
    expect(byUsername.body.doctor.username).toBe('dr.mendoza');
    expect(typeof byUsername.body.token).toBe('string');

    const byEmail = await request(app).post('/api/auth/login').send({
      identifier: 'CARLOS.MENDOZA@LOCALDOCTORS.TEST',
      password: 'ClaveLegacy123',
    });
    expect(byEmail.status).toBe(200);
    expect(byEmail.body.doctor.email).toBe('carlos.mendoza@localdoctors.test');

    const badPass = await request(app).post('/api/auth/login').send({
      identifier: 'dr.mendoza',
      password: 'IncorrectaPassword',
    });
    expect(badPass.status).toBe(401);
  });

  it('3. Rechaza con 403 cuentas existentes con role patient o admin aunque la contraseña sea correcta', async () => {
    const app = createTestApp();
    const db = getDatabase();
    const hash = await bcrypt.hash('PasswordValida123', 10);

    db.prepare(
      `INSERT INTO users (email, username, password_hash, role, name)
       VALUES (?, ?, ?, 'patient', ?)`
    ).run('paciente@localdoctors.test', 'paciente.uno', hash, 'Paciente Uno');

    db.prepare(
      `INSERT INTO users (email, username, password_hash, role, name)
       VALUES (?, ?, ?, 'admin', ?)`
    ).run('admin@localdoctors.test', 'admin.uno', hash, 'Admin Uno');

    const patientRes = await request(app).post('/api/auth/login').send({
      identifier: 'paciente@localdoctors.test',
      password: 'PasswordValida123',
    });
    expect(patientRes.status).toBe(403);
    expect(patientRes.body.error).toBe(
      'Acceso denegado: solo las cuentas de doctor pueden iniciar sesión.'
    );

    const adminRes = await request(app).post('/api/auth/login').send({
      identifier: 'admin.uno',
      password: 'PasswordValida123',
    });
    expect(adminRes.status).toBe(403);
    expect(adminRes.body.error).toBe(
      'Acceso denegado: solo las cuentas de doctor pueden iniciar sesión.'
    );
  });

  it('4. Mantiene máximo las 3 sesiones más recientes en recent-sessions sin exponer password_hash ni token', async () => {
    const app = createTestApp();

    const doctors = [
      {
        first_name: 'Ana',
        last_name: 'Uno',
        role_title: 'Pediatría',
        email: 'ana1@localdoctors.test',
        username: 'dr.uno',
        password: 'Password1234',
      },
      {
        first_name: 'Luis',
        last_name: 'Dos',
        role_title: 'Neurología',
        email: 'luis2@localdoctors.test',
        username: 'dr.dos',
        password: 'Password1234',
      },
      {
        first_name: 'Sofía',
        last_name: 'Tres',
        role_title: 'Dermatología',
        email: 'sofia3@localdoctors.test',
        username: 'dr.tres',
        password: 'Password1234',
      },
      {
        first_name: 'Marco',
        last_name: 'Cuatro',
        role_title: 'Traumatología',
        email: 'marco4@localdoctors.test',
        username: 'dr.cuatro',
        password: 'Password1234',
      },
    ];

    const registeredIds: number[] = [];
    for (const doc of doctors) {
      const res = await request(app).post('/api/auth/register').send(doc);
      expect(res.status).toBe(201);
      registeredIds.push(res.body.doctor.id);
    }

    const recentRes = await request(app).get('/api/auth/recent-sessions');
    expect(recentRes.status).toBe(200);
    expect(recentRes.body.sessions).toHaveLength(3);

    const identifiers = recentRes.body.sessions.map(
      (s: { identifier: string }) => s.identifier
    );
    expect(identifiers).toEqual(['dr.cuatro', 'dr.tres', 'dr.dos']);

    for (const session of recentRes.body.sessions) {
      expect(session).not.toHaveProperty('password_hash');
      expect(session).not.toHaveProperty('token');
      expect(Object.keys(session).sort()).toEqual([
        'display_name',
        'doctor_id',
        'identifier',
        'last_login_at',
        'role_title',
      ]);
    }

    const deleteRes = await request(app).delete(
      `/api/auth/recent-sessions/${registeredIds[3]}`
    );
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({ deleted: true });

    const afterDeleteRes = await request(app).get('/api/auth/recent-sessions');
    expect(afterDeleteRes.body.sessions).toHaveLength(2);
    expect(
      afterDeleteRes.body.sessions.map((s: { identifier: string }) => s.identifier)
    ).toEqual(['dr.tres', 'dr.dos']);
  });

  it('5. Devuelve 401 al acceder a /api/auth/me sin token o con token inválido', async () => {
    const app = createTestApp();

    const noTokenRes = await request(app).get('/api/auth/me');
    expect(noTokenRes.status).toBe(401);

    const invalidTokenRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(invalidTokenRes.status).toBe(401);
  });
});
