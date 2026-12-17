import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { getConfig, loadOrCreateJwtSecret, resolveDefaultDataDir } from '../src/config';
import { closeDatabase, getDatabase, initDatabase } from '../src/database/connection';
import { runMigrations } from '../src/database/migrations';
import { seedDatabase } from '../src/database/seed';

const runtimeRequire = createRequire(path.join(process.cwd(), 'package.json'));
const { DatabaseSync: SqliteDatabaseSync } = runtimeRequire('node:sqlite') as {
  DatabaseSync: new (location: string) => DatabaseSync;
};

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'localdoctors-mod01-'));
  tempDirs.push(dir);
  return dir;
}

function createLegacyFixtureDb(dbPath: string): void {
  const legacyDb = new SqliteDatabaseSync(dbPath);
  legacyDb.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('doctor', 'patient', 'admin')),
      name TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE patients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE NOT NULL REFERENCES users(id),
      date_of_birth TEXT NOT NULL,
      gender TEXT CHECK(gender IN ('male', 'female', 'other')),
      blood_type TEXT CHECK(blood_type IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
      allergies TEXT,
      emergency_contact TEXT,
      emergency_phone TEXT,
      assigned_doctor_id INTEGER REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT DEFAULT NULL
    );

    CREATE TABLE appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      doctor_id INTEGER NOT NULL REFERENCES users(id),
      date_time TEXT NOT NULL,
      duration_minutes INTEGER DEFAULT 30,
      status TEXT DEFAULT 'scheduled' CHECK(status IN ('scheduled','confirmed','completed','cancelled')),
      reason TEXT,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE health_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      metric_type TEXT NOT NULL,
      value REAL NOT NULL,
      secondary_value REAL,
      unit TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      recorded_by INTEGER REFERENCES users(id),
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      severity TEXT DEFAULT 'info',
      read INTEGER DEFAULT 0,
      related_metric_id INTEGER REFERENCES health_metrics(id),
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      metric_type TEXT NOT NULL,
      value REAL NOT NULL,
      secondary_value REAL,
      severity TEXT NOT NULL CHECK(severity IN ('warning','critical')),
      created_at TEXT DEFAULT (datetime('now')),
      acknowledged INTEGER DEFAULT 0 CHECK(acknowledged IN (0, 1))
    );

    CREATE TABLE audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      action TEXT NOT NULL,
      resource TEXT NOT NULL,
      resource_id INTEGER,
      details TEXT,
      ip_address TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);

  const insertUser = legacyDb.prepare(
    'INSERT INTO users (email, password_hash, role, name) VALUES (?, ?, ?, ?)'
  );

  // 1 admin + 3 doctores (dos con misma parte local de email para probar desambiguación)
  insertUser.run('admin@healthtrack.com', '$2b$10$hashadmin', 'admin', 'Administrador Sistema');
  const d1 = insertUser.run('elena@healthtrack.com', '$2b$10$hashdoc1', 'doctor', 'Dra. Elena Martínez').lastInsertRowid;
  const d2 = insertUser.run('elena@clinica.org', '$2b$10$hashdoc2', 'doctor', 'Dra. Elena Gómez').lastInsertRowid;
  const d3 = insertUser.run('james.chen@healthtrack.com', '$2b$10$hashdoc3', 'doctor', 'Dr. James Chen').lastInsertRowid;

  const doctorIds = [d1, d2, d3];
  const insertPatient = legacyDb.prepare(`
    INSERT INTO patients (user_id, date_of_birth, gender, blood_type, allergies, emergency_contact, emergency_phone, assigned_doctor_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertAppt = legacyDb.prepare(`
    INSERT INTO appointments (patient_id, doctor_id, date_time, duration_minutes, status, reason, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  for (let i = 1; i <= 8; i += 1) {
    const uRes = insertUser.run(
      `paciente${i}@email.com`,
      '$2b$10$hashpat',
      'patient',
      `Paciente Demo ${i}`
    );
    const assignedDoc = doctorIds[(i - 1) % doctorIds.length];
    const pRes = insertPatient.run(
      uRes.lastInsertRowid,
      `198${i}-05-10`,
      i % 2 === 0 ? 'female' : 'male',
      'O+',
      '[]',
      `Contacto ${i}`,
      `+34 600 000 00${i}`,
      assignedDoc
    );
    insertAppt.run(
      pRes.lastInsertRowid,
      assignedDoc,
      `2026-05-0${i}T10:00:00`,
      30,
      'scheduled',
      `Control general ${i}`,
      `Nota previa ${i}`
    );
  }

  legacyDb
    .prepare(
      "INSERT INTO health_metrics (patient_id, metric_type, value, unit, recorded_at, recorded_by) VALUES (1, 'glucose', 95, 'mg/dL', '2026-01-01T10:00:00', ?)"
    )
    .run(d1);
  legacyDb
    .prepare(
      "INSERT INTO alerts (patient_id, metric_type, value, severity) VALUES (1, 'glucose', 190, 'critical')"
    )
    .run();
  legacyDb
    .prepare(
      "INSERT INTO notifications (patient_id, type, title, message, related_metric_id) VALUES (1, 'metric_critical', 'Alerta', 'Glucosa alta', 1)"
    )
    .run();

  legacyDb.close();
}

afterEach(() => {
  closeDatabase();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('MOD-01: Config, limpieza heredada y migración no destructiva SQLite', () => {
  it('1. Migra BD fixture heredada conservando 8 pacientes, citas y doctores, creando .bak.* y borrando tablas heredadas', () => {
    const tempDir = createTempDir();
    const legacySourcePath = path.join(tempDir, 'legacy-healthtrack.db');
    const targetDbPath = path.join(tempDir, 'data', 'healthtrack.db');

    createLegacyFixtureDb(legacySourcePath);
    const originalSize = fs.statSync(legacySourcePath).size;

    const db = initDatabase(targetDbPath, legacySourcePath);

    // Verifica que el archivo legado original permaneció intacto
    expect(fs.existsSync(legacySourcePath)).toBe(true);
    expect(fs.statSync(legacySourcePath).size).toBe(originalSize);

    // Verifica respaldo .bak.* creado en el directorio destino
    const dataFiles = fs.readdirSync(path.dirname(targetDbPath));
    const backupFiles = dataFiles.filter((f) => f.startsWith('healthtrack.db.bak.'));
    expect(backupFiles.length).toBe(1);

    // Verifica los 8 pacientes con su assigned_doctor_id, full_name y email intactos
    const patients = db
      .prepare('SELECT id, user_id, full_name, email, assigned_doctor_id FROM patients ORDER BY id ASC')
      .all() as { id: number; user_id: number | null; full_name: string; email: string | null; assigned_doctor_id: number }[];
    expect(patients).toHaveLength(8);
    expect(patients[0].full_name).toBe('Paciente Demo 1');
    expect(patients[0].email).toBe('paciente1@email.com');
    expect(patients.every((p) => p.assigned_doctor_id >= 2 && p.assigned_doctor_id <= 4)).toBe(true);

    // Verifica citas preservadas + nuevas columnas
    const appts = db
      .prepare('SELECT id, patient_id, doctor_id, reason, notes, reminder_dismissed, updated_at FROM appointments ORDER BY id ASC')
      .all() as { id: number; patient_id: number; doctor_id: number; reason: string; notes: string | null; reminder_dismissed: number; updated_at: string | null }[];
    expect(appts).toHaveLength(8);
    expect(appts[0].reason).toBe('Control general 1');
    expect(appts[0].notes).toBe('Nota previa 1');
    expect(appts[0].reminder_dismissed).toBe(0);
    expect(appts[0].updated_at).toBeNull();

    // Verifica columnas migradas de los 3 doctores y unicidad de username
    const doctors = db
      .prepare("SELECT id, email, username, first_name, last_name, role_title FROM users WHERE role = 'doctor' ORDER BY id ASC")
      .all() as { id: number; email: string; username: string | null; first_name: string | null; last_name: string | null; role_title: string | null }[];
    expect(doctors).toHaveLength(3);
    expect(doctors.map((d) => d.username)).toEqual(['elena', 'elena2', 'james.chen']);
    expect(doctors.every((d) => Boolean(d.first_name) && Boolean(d.last_name) && d.role_title === 'Médico General')).toBe(true);

    // Verifica eliminación de tablas heredadas
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as { name: string }[];
    const tableNames = new Set(tables.map((t) => t.name));
    expect(tableNames.has('alerts')).toBe(false);
    expect(tableNames.has('health_metrics')).toBe(false);
    expect(tableNames.has('notifications')).toBe(false);
    expect(tableNames.has('recent_sessions')).toBe(true);
    expect(tableNames.has('patient_files')).toBe(true);
    expect(tableNames.has('doctor_guides')).toBe(true);
    expect(tableNames.has('audit_log')).toBe(true);
    expect(tableNames.has('schema_migrations')).toBe(true);
  });

  it('2. Segunda ejecución de runMigrations es idempotente (applied: false)', () => {
    const tempDir = createTempDir();
    const dbPath = path.join(tempDir, 'healthtrack.db');
    createLegacyFixtureDb(dbPath);

    const db = initDatabase(dbPath, null);
    const secondResult = runMigrations(db, dbPath);

    expect(secondResult).toEqual({
      applied: false,
      backupPath: null,
      migratedDoctors: 0,
      migratedPatients: 0,
      removedLegacyTables: [],
    });

    const patientCount = db.prepare('SELECT COUNT(*) AS count FROM patients').get() as { count: number };
    expect(Number(patientCount.count)).toBe(8);
  });

  it('3. Creación de esquema en BD virgen funciona con foreign_keys = ON, WAL y seed idempotente', () => {
    const tempDir = createTempDir();
    const dbPath = path.join(tempDir, 'virgin', 'healthtrack.db');

    const db = initDatabase(dbPath, null);
    expect(getDatabase()).toBe(db);

    const fkRow = db.prepare('PRAGMA foreign_keys;').get() as { foreign_keys: number };
    const journalRow = db.prepare('PRAGMA journal_mode;').get() as { journal_mode: string };
    expect(fkRow.foreign_keys).toBe(1);
    expect(journalRow.journal_mode.toLowerCase()).toBe('wal');

    seedDatabase(db);
    const firstCount = db
      .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'doctor'")
      .get() as { count: number };
    expect(Number(firstCount.count)).toBe(3);

    // Segundo seed no duplica doctores
    seedDatabase(db);
    const secondCount = db
      .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'doctor'")
      .get() as { count: number };
    expect(Number(secondCount.count)).toBe(3);
  });

  it('4. Config resuelve dataDir multiplataforma y persiste .jwt_secret cuando no existe en entorno', () => {
    const tempDir = createTempDir();
    expect(resolveDefaultDataDir('win32', { APPDATA: 'C:\\Users\\Doc\\AppData\\Roaming' })).toBe(
      path.join('C:\\Users\\Doc\\AppData\\Roaming', 'LocalDoctors')
    );
    expect(resolveDefaultDataDir('linux', { XDG_DATA_HOME: '/home/doc/.local/share' })).toBe(
      path.join('/home/doc/.local/share', 'LocalDoctors')
    );

    const secret1 = loadOrCreateJwtSecret(tempDir, undefined, 'development');
    const secret2 = loadOrCreateJwtSecret(tempDir, undefined, 'development');
    expect(secret1.length).toBeGreaterThanOrEqual(64);
    expect(secret1).toBe(secret2);
    expect(fs.existsSync(path.join(tempDir, '.jwt_secret'))).toBe(true);

    const cfg = getConfig({ port: 0, dataDir: tempDir });
    expect(cfg.port).toBe(0);
    expect(cfg.storageDir).toBe(path.join(tempDir, 'storage'));
    expect(cfg.tmpDir).toBe(path.join(tempDir, 'tmp'));
    expect(cfg.maxFileSizeBytes).toBe(200 * 1024 * 1024);
    expect(cfg.maxRecentSessions).toBe(3);
    expect(cfg.reminderWindowHours).toBe(24);
  });
});
