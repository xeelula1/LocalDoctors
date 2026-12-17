import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';

export interface MigrationResult {
  applied: boolean;
  backupPath: string | null;
  migratedDoctors: number;
  migratedPatients: number;
  removedLegacyTables: string[];
  appliedVersions?: string[];
}

const MIGRATION_VERSION = '002_localdoctors_v2';
const MIGRATION_V21_VERSION = '003_localdoctors_v2_1';
const LEGACY_TABLES = ['alerts', 'health_metrics', 'notifications'] as const;

interface TableColumnInfo {
  name: string;
}

interface LegacyDoctorRow {
  id: number;
  email: string;
  username: string | null;
  name: string;
  first_name: string | null;
  last_name: string | null;
  role_title: string | null;
}

function formatBackupTimestamp(date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

function tableExists(db: DatabaseSync, tableName: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { name: string } | undefined;
  return Boolean(row);
}

function getColumnNames(db: DatabaseSync, tableName: string): Set<string> {
  const cols = db
    .prepare(`PRAGMA table_info(${tableName})`)
    .all() as unknown as TableColumnInfo[];
  return new Set(cols.map((c) => c.name));
}

function buildUniqueUsername(email: string, usedUsernames: Set<string>): string {
  const rawLocal = (email.split('@')[0] || 'doctor').toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const base = rawLocal || 'doctor';
  if (!usedUsernames.has(base)) {
    usedUsernames.add(base);
    return base;
  }

  let suffix = 2;
  while (usedUsernames.has(`${base}${suffix}`)) {
    suffix += 1;
  }
  const candidate = `${base}${suffix}`;
  usedUsernames.add(candidate);
  return candidate;
}

function createV2CoreTables(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      username TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('doctor', 'patient', 'admin')),
      name TEXT NOT NULL,
      first_name TEXT,
      last_name TEXT,
      role_title TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique
      ON users(LOWER(username))
      WHERE username IS NOT NULL;

    CREATE TABLE IF NOT EXISTS patients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
      full_name TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      date_of_birth TEXT,
      gender TEXT,
      blood_type TEXT,
      allergies TEXT,
      emergency_contact TEXT,
      emergency_phone TEXT,
      clinical_summary TEXT,
      assigned_doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_patients_doctor
      ON patients(assigned_doctor_id, deleted_at);

    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date_time TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      status TEXT NOT NULL DEFAULT 'scheduled'
        CHECK (status IN ('scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled')),
      reason TEXT NOT NULL,
      notes TEXT,
      reminder_dismissed INTEGER NOT NULL DEFAULT 0 CHECK (reminder_dismissed IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_appointments_doctor_date
      ON appointments(doctor_id, date_time, status);
  `);
}

function createV2ExtensionTables(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS recent_sessions (
      doctor_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      identifier TEXT NOT NULL,
      display_name TEXT NOT NULL,
      role_title TEXT NOT NULL,
      last_login_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_recent_sessions_last
      ON recent_sessions(last_login_at DESC);

    CREATE TABLE IF NOT EXISTS patient_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      relative_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      extension TEXT NOT NULL,
      size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 26214400),
      file_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_patient_files_patient_doctor
      ON patient_files(patient_id, doctor_id, file_date DESC);

    CREATE TABLE IF NOT EXISTS doctor_guides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      relative_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      extension TEXT NOT NULL,
      size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 26214400),
      file_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_doctor_guides_doctor
      ON doctor_guides(doctor_id, category, file_date DESC);

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      resource TEXT NOT NULL,
      resource_id INTEGER,
      details TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

function migrateLegacyUsers(db: DatabaseSync): number {
  const userCols = getColumnNames(db, 'users');
  if (!userCols.has('username')) {
    db.exec('ALTER TABLE users ADD COLUMN username TEXT;');
  }
  if (!userCols.has('first_name')) {
    db.exec('ALTER TABLE users ADD COLUMN first_name TEXT;');
  }
  if (!userCols.has('last_name')) {
    db.exec('ALTER TABLE users ADD COLUMN last_name TEXT;');
  }
  if (!userCols.has('role_title')) {
    db.exec('ALTER TABLE users ADD COLUMN role_title TEXT;');
  }

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique
      ON users(LOWER(username))
      WHERE username IS NOT NULL;
  `);

  const existingUsernames = db
    .prepare('SELECT LOWER(username) AS uname FROM users WHERE username IS NOT NULL')
    .all() as { uname: string }[];
  const usedUsernames = new Set(existingUsernames.map((r) => r.uname));

  const doctors = db
    .prepare(
      "SELECT id, email, username, name, first_name, last_name, role_title FROM users WHERE role = 'doctor' ORDER BY id ASC"
    )
    .all() as unknown as LegacyDoctorRow[];

  const updateDoctor = db.prepare(`
    UPDATE users
    SET username = ?, first_name = ?, last_name = ?, role_title = ?
    WHERE id = ?
  `);

  let migratedDoctors = 0;
  for (const doc of doctors) {
    const needsIdentity = !doc.first_name || !doc.username;
    if (!needsIdentity && doc.last_name && doc.role_title) {
      continue;
    }

    const tokens = (doc.name || '').trim().split(/\s+/).filter(Boolean);
    const firstName = doc.first_name?.trim() || tokens[0] || 'Doctor';
    const lastName =
      doc.last_name?.trim() || (tokens.length > 1 ? tokens.slice(1).join(' ') : 'Doctor');
    const roleTitle = doc.role_title?.trim() || 'Médico General';
    const username = doc.username?.trim()
      ? doc.username.trim()
      : buildUniqueUsername(doc.email, usedUsernames);

    updateDoctor.run(username, firstName, lastName, roleTitle, doc.id);
    if (needsIdentity) {
      migratedDoctors += 1;
    }
  }

  return migratedDoctors;
}

function migrateLegacyPatients(db: DatabaseSync): number {
  if (!tableExists(db, 'patients')) {
    db.exec(`
      CREATE TABLE patients (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
        full_name TEXT NOT NULL,
        email TEXT,
        phone TEXT,
        date_of_birth TEXT,
        gender TEXT,
        blood_type TEXT,
        allergies TEXT,
        emergency_contact TEXT,
        emergency_phone TEXT,
        clinical_summary TEXT,
        assigned_doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_patients_doctor
        ON patients(assigned_doctor_id, deleted_at);
    `);
    return 0;
  }

  const cols = getColumnNames(db, 'patients');
  const fullNameExpr = cols.has('full_name')
    ? "COALESCE(NULLIF(TRIM(p.full_name), ''), NULLIF(TRIM(u.name), ''), 'Paciente #' || p.id)"
    : "COALESCE(NULLIF(TRIM(u.name), ''), 'Paciente #' || p.id)";
  const emailExpr = cols.has('email') ? 'COALESCE(p.email, u.email)' : 'u.email';
  const phoneExpr = cols.has('phone') ? 'p.phone' : 'NULL';
  const clinicalSummaryExpr = cols.has('clinical_summary') ? 'p.clinical_summary' : 'NULL';
  const deletedAtExpr = cols.has('deleted_at') ? 'p.deleted_at' : 'NULL';

  db.exec(`
    DROP TABLE IF EXISTS patients_v2;
    CREATE TABLE patients_v2 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
      full_name TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      date_of_birth TEXT,
      gender TEXT,
      blood_type TEXT,
      allergies TEXT,
      emergency_contact TEXT,
      emergency_phone TEXT,
      clinical_summary TEXT,
      assigned_doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );

    INSERT INTO patients_v2 (
      id,
      user_id,
      full_name,
      email,
      phone,
      date_of_birth,
      gender,
      blood_type,
      allergies,
      emergency_contact,
      emergency_phone,
      clinical_summary,
      assigned_doctor_id,
      created_at,
      deleted_at
    )
    SELECT
      p.id,
      p.user_id,
      ${fullNameExpr},
      ${emailExpr},
      ${phoneExpr},
      p.date_of_birth,
      p.gender,
      p.blood_type,
      p.allergies,
      p.emergency_contact,
      p.emergency_phone,
      ${clinicalSummaryExpr},
      COALESCE(
        p.assigned_doctor_id,
        (SELECT id FROM users WHERE role = 'doctor' ORDER BY id ASC LIMIT 1),
        (SELECT id FROM users ORDER BY id ASC LIMIT 1)
      ),
      COALESCE(p.created_at, datetime('now')),
      ${deletedAtExpr}
    FROM patients p
    LEFT JOIN users u ON u.id = p.user_id;
  `);

  const countRow = db.prepare('SELECT COUNT(*) AS count FROM patients_v2').get() as { count: number };
  db.exec(`
    DROP TABLE patients;
    ALTER TABLE patients_v2 RENAME TO patients;
    CREATE INDEX IF NOT EXISTS idx_patients_doctor
      ON patients(assigned_doctor_id, deleted_at);
  `);

  return Number(countRow.count);
}

function migrateLegacyAppointments(db: DatabaseSync): void {
  if (!tableExists(db, 'appointments')) {
    db.exec(`
      CREATE TABLE appointments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
        doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        date_time TEXT NOT NULL,
        duration_minutes INTEGER NOT NULL DEFAULT 30,
        status TEXT NOT NULL DEFAULT 'scheduled'
          CHECK (status IN ('scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled')),
        reason TEXT NOT NULL,
        notes TEXT,
        reminder_dismissed INTEGER NOT NULL DEFAULT 0 CHECK (reminder_dismissed IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_appointments_doctor_date
        ON appointments(doctor_id, date_time, status);
    `);
    return;
  }

  const cols = getColumnNames(db, 'appointments');
  const reminderExpr = cols.has('reminder_dismissed')
    ? 'COALESCE(reminder_dismissed, 0)'
    : '0';
  const updatedAtExpr = cols.has('updated_at') ? 'updated_at' : 'NULL';

  db.exec(`
    DROP TABLE IF EXISTS appointments_v2;
    CREATE TABLE appointments_v2 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date_time TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      status TEXT NOT NULL DEFAULT 'scheduled'
        CHECK (status IN ('scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled')),
      reason TEXT NOT NULL,
      notes TEXT,
      reminder_dismissed INTEGER NOT NULL DEFAULT 0 CHECK (reminder_dismissed IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT
    );

    INSERT INTO appointments_v2 (
      id,
      patient_id,
      doctor_id,
      date_time,
      duration_minutes,
      status,
      reason,
      notes,
      reminder_dismissed,
      created_at,
      updated_at
    )
    SELECT
      id,
      patient_id,
      doctor_id,
      date_time,
      COALESCE(duration_minutes, 30),
      COALESCE(status, 'scheduled'),
      COALESCE(reason, ''),
      notes,
      ${reminderExpr},
      COALESCE(created_at, datetime('now')),
      ${updatedAtExpr}
    FROM appointments;

    DROP TABLE appointments;
    ALTER TABLE appointments_v2 RENAME TO appointments;
    CREATE INDEX IF NOT EXISTS idx_appointments_doctor_date
      ON appointments(doctor_id, date_time, status);
  `);
}

function restoreBackupIfNeeded(dbFilePath: string | undefined, backupPath: string | null): void {
  if (backupPath && dbFilePath && dbFilePath !== ':memory:' && fs.existsSync(backupPath)) {
    try {
      fs.copyFileSync(backupPath, dbFilePath);
    } catch {
      // Best-effort restore when SQLite file handle is still active; caller receives thrown error.
    }
  }
}

function applyV21Migration(db: DatabaseSync): void {
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN IMMEDIATE;');

  try {
    db.exec(`
      DROP TABLE IF EXISTS patient_files_v21;
      CREATE TABLE patient_files_v21 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
        doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        original_name TEXT NOT NULL,
        stored_name TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        extension TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 209715200),
        file_date TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO patient_files_v21 (
        id, patient_id, doctor_id, original_name, stored_name, relative_path,
        mime_type, extension, size_bytes, file_date, created_at
      )
      SELECT
        id, patient_id, doctor_id, original_name, stored_name, relative_path,
        mime_type, extension, size_bytes, file_date, created_at
      FROM patient_files;
      DROP TABLE patient_files;
      ALTER TABLE patient_files_v21 RENAME TO patient_files;
      CREATE INDEX IF NOT EXISTS idx_patient_files_patient_doctor
        ON patient_files(patient_id, doctor_id, file_date DESC);

      DROP TABLE IF EXISTS doctor_guides_v21;
      CREATE TABLE doctor_guides_v21 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'General',
        original_name TEXT NOT NULL,
        stored_name TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        extension TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 209715200),
        file_date TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO doctor_guides_v21 (
        id, doctor_id, title, category, original_name, stored_name, relative_path,
        mime_type, extension, size_bytes, file_date, created_at
      )
      SELECT
        id, doctor_id, title, category, original_name, stored_name, relative_path,
        mime_type, extension, size_bytes, file_date, created_at
      FROM doctor_guides;
      DROP TABLE doctor_guides;
      ALTER TABLE doctor_guides_v21 RENAME TO doctor_guides;
      CREATE INDEX IF NOT EXISTS idx_doctor_guides_doctor
        ON doctor_guides(doctor_id, category, file_date DESC);

      CREATE TABLE IF NOT EXISTS recipe_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        file_type TEXT NOT NULL CHECK (file_type IN ('pdf', 'docx')),
        original_name TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        margins_json TEXT NOT NULL DEFAULT '{"top":120,"right":48,"bottom":72,"left":48,"fontSize":11}',
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_recipe_templates_doctor
        ON recipe_templates(doctor_id, is_active, id DESC);

      CREATE TABLE IF NOT EXISTS patient_recipes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
        appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
        template_id INTEGER REFERENCES recipe_templates(id) ON DELETE SET NULL,
        patient_name TEXT NOT NULL,
        recipe_text TEXT NOT NULL,
        medications_text TEXT,
        instructions_text TEXT,
        issue_date TEXT,
        file_type TEXT NOT NULL CHECK (file_type IN ('pdf', 'docx')),
        original_name TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_patient_recipes_patient_doctor
        ON patient_recipes(patient_id, doctor_id, created_at DESC, id DESC);
    `);

    db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(MIGRATION_V21_VERSION);

    const preCommitFkErrors = db.prepare('PRAGMA foreign_key_check;').all();
    if (preCommitFkErrors.length > 0) {
      throw new Error(
        `Foreign key check failed during v2.1 migration: ${JSON.stringify(preCommitFkErrors)}`
      );
    }

    db.exec('COMMIT;');
  } catch (error) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback errors if transaction already aborted.
    }
    db.exec('PRAGMA foreign_keys = ON;');
    throw error;
  }

  db.exec('PRAGMA foreign_keys = ON;');
  const postCommitFkErrors = db.prepare('PRAGMA foreign_key_check;').all();
  if (postCommitFkErrors.length > 0) {
    throw new Error(
      `Foreign key check failed after v2.1 commit: ${JSON.stringify(postCommitFkErrors)}`
    );
  }
}

function ensurePatientRecipesColumns(db: DatabaseSync): boolean {
  if (!tableExists(db, 'patient_recipes')) {
    return false;
  }
  const cols = getColumnNames(db, 'patient_recipes');
  let altered = false;
  if (!cols.has('issue_date')) {
    db.exec('ALTER TABLE patient_recipes ADD COLUMN issue_date TEXT;');
    altered = true;
  }
  if (!cols.has('medications_text')) {
    db.exec('ALTER TABLE patient_recipes ADD COLUMN medications_text TEXT;');
    altered = true;
  }
  if (!cols.has('instructions_text')) {
    db.exec('ALTER TABLE patient_recipes ADD COLUMN instructions_text TEXT;');
    altered = true;
  }
  return altered;
}

/**
 * Executes idempotent SQLite schema creation / non-destructive v2 & v2.1 migrations.
 */
export function runMigrations(db: DatabaseSync, dbFilePath?: string): MigrationResult {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const alreadyAppliedV2 = db
    .prepare('SELECT version FROM schema_migrations WHERE version = ?')
    .get(MIGRATION_VERSION) as { version: string } | undefined;

  const alreadyAppliedV21 = db
    .prepare('SELECT version FROM schema_migrations WHERE version = ?')
    .get(MIGRATION_V21_VERSION) as { version: string } | undefined;

  if (alreadyAppliedV2 && alreadyAppliedV21) {
    const columnsAdded = ensurePatientRecipesColumns(db);
    return {
      applied: columnsAdded,
      backupPath: null,
      migratedDoctors: 0,
      migratedPatients: 0,
      removedLegacyTables: [],
    };
  }

  let backupPath: string | null = null;
  let migratedDoctors = 0;
  let migratedPatients = 0;
  const removedLegacyTables: string[] = [];
  const appliedVersions: string[] = [];

  if (!alreadyAppliedV2) {
    const hasLegacyUsers = tableExists(db, 'users');

    if (hasLegacyUsers && dbFilePath && dbFilePath !== ':memory:' && fs.existsSync(dbFilePath)) {
      try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        // Ignore checkpoint errors when journal mode is not WAL.
      }
      backupPath = `${dbFilePath}.bak.${formatBackupTimestamp()}`;
      fs.copyFileSync(dbFilePath, backupPath);
    }

    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');

    try {
      if (!hasLegacyUsers) {
        createV2CoreTables(db);
      } else {
        migratedDoctors = migrateLegacyUsers(db);
        migratedPatients = migrateLegacyPatients(db);
        migrateLegacyAppointments(db);
      }

      for (const legacyTable of LEGACY_TABLES) {
        if (tableExists(db, legacyTable)) {
          removedLegacyTables.push(legacyTable);
        }
        db.exec(`DROP TABLE IF EXISTS ${legacyTable};`);
      }

      createV2ExtensionTables(db);

      db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(MIGRATION_VERSION);

      const preCommitFkErrors = db.prepare('PRAGMA foreign_key_check;').all();
      if (preCommitFkErrors.length > 0) {
        throw new Error(`Foreign key check failed during migration: ${JSON.stringify(preCommitFkErrors)}`);
      }

      db.exec('COMMIT;');
    } catch (error) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // Ignore rollback errors if transaction already aborted.
      }
      db.exec('PRAGMA foreign_keys = ON;');
      throw error;
    }

    db.exec('PRAGMA foreign_keys = ON;');
    const postCommitFkErrors = db.prepare('PRAGMA foreign_key_check;').all();
    if (postCommitFkErrors.length > 0) {
      restoreBackupIfNeeded(dbFilePath, backupPath);
      throw new Error(`Foreign key check failed after commit: ${JSON.stringify(postCommitFkErrors)}`);
    }

    appliedVersions.push(MIGRATION_VERSION);
  }

  if (!alreadyAppliedV21) {
    applyV21Migration(db);
    appliedVersions.push(MIGRATION_V21_VERSION);
  }

  ensurePatientRecipesColumns(db);

  return {
    applied: appliedVersions.length > 0,
    backupPath,
    migratedDoctors,
    migratedPatients,
    removedLegacyTables,
    appliedVersions,
  };
}
