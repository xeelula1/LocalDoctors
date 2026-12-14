import bcrypt from 'bcryptjs';
import type { DatabaseSync } from 'node:sqlite';
import { closeDatabase, initDatabase } from './connection';

const BCRYPT_ROUNDS = 10;

interface DemoDoctorSeed {
  email: string;
  username: string;
  firstName: string;
  lastName: string;
  roleTitle: string;
  password: string;
}

const DEMO_DOCTORS: DemoDoctorSeed[] = [
  {
    email: 'elena.martinez@localdoctors.local',
    username: 'elena.martinez',
    firstName: 'Elena',
    lastName: 'Martínez',
    roleTitle: 'Cardiología',
    password: 'Doctor123!',
  },
  {
    email: 'james.chen@localdoctors.local',
    username: 'james.chen',
    firstName: 'James',
    lastName: 'Chen',
    roleTitle: 'Medicina Interna',
    password: 'Doctor123!',
  },
  {
    email: 'sarah.okonkwo@localdoctors.local',
    username: 'sarah.okonkwo',
    firstName: 'Sarah',
    lastName: 'Okonkwo',
    roleTitle: 'Médico General',
    password: 'Doctor123!',
  },
];

/**
 * Inserts demo doctors only when the database has zero doctors.
 * Never touches legacy health_metrics or alerts tables.
 */
export function seedDatabase(db: DatabaseSync): void {
  const row = db
    .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'doctor'")
    .get() as { count: number };

  if (Number(row.count) > 0) {
    return;
  }

  const insertDoctor = db.prepare(`
    INSERT INTO users (email, username, password_hash, role, name, first_name, last_name, role_title)
    VALUES (?, ?, ?, 'doctor', ?, ?, ?, ?)
  `);

  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const doc of DEMO_DOCTORS) {
      const fullName = `${doc.firstName} ${doc.lastName}`.trim();
      const hash = bcrypt.hashSync(doc.password, BCRYPT_ROUNDS);
      insertDoctor.run(
        doc.email,
        doc.username,
        hash,
        fullName,
        doc.firstName,
        doc.lastName,
        doc.roleTitle
      );
    }
    db.exec('COMMIT;');
  } catch (error) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback errors if transaction already closed.
    }
    throw error;
  }
}

if (require.main === module) {
  if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test') {
    throw new Error('Seeding is only allowed when NODE_ENV is development or test');
  }
  const db = initDatabase();
  try {
    seedDatabase(db);
  } finally {
    closeDatabase();
  }
}
