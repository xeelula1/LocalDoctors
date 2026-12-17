import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { DatabaseSync } from 'node:sqlite';
import { getConfig } from '../config';
import type { LoginDoctorInput, RegisterDoctorInput } from './auth.schemas';

const BCRYPT_SALT_ROUNDS = 10;
const DOCTOR_ONLY_DENIED_MESSAGE =
  'Acceso denegado: solo las cuentas de doctor pueden iniciar sesión.';

export interface DoctorPublicDTO {
  id: number;
  first_name: string;
  last_name: string;
  name: string;
  role_title: string;
  email: string;
  username: string;
  created_at: string;
}

export interface RecentSessionDTO {
  doctor_id: number;
  identifier: string;
  display_name: string;
  role_title: string;
  last_login_at: string;
}

export interface AuthResponseDTO {
  token: string;
  doctor: DoctorPublicDTO;
}

export interface DoctorTokenPayload {
  doctorId: number;
  email: string;
  username: string;
  role: 'doctor';
  name: string;
  role_title: string;
}

interface UserRow {
  id: number;
  email: string;
  username: string | null;
  password_hash: string;
  role: 'doctor' | 'patient' | 'admin';
  name: string;
  first_name: string | null;
  last_name: string | null;
  role_title: string | null;
  created_at: string;
}

export class ConflictError extends Error {
  readonly statusCode = 409;

  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

export class ForbiddenError extends Error {
  readonly statusCode = 403;

  constructor(message: string) {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export class UnauthorizedError extends Error {
  readonly statusCode = 401;

  constructor(message: string) {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export class NotFoundError extends Error {
  readonly statusCode = 404;

  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

function toDoctorPublicDTO(row: UserRow): DoctorPublicDTO {
  const nameParts = row.name.trim().split(/\s+/);
  const firstName = row.first_name?.trim() || nameParts[0] || row.name;
  const lastName = row.last_name?.trim() || nameParts.slice(1).join(' ');

  return {
    id: Number(row.id),
    first_name: firstName,
    last_name: lastName,
    name: row.name,
    role_title: row.role_title?.trim() || 'Médico',
    email: row.email,
    username: row.username?.trim() || row.email,
    created_at: row.created_at,
  };
}

function generateDoctorToken(doctor: DoctorPublicDTO): string {
  const { jwtSecret, jwtExpiresIn } = getConfig();
  const payload: DoctorTokenPayload = {
    doctorId: doctor.id,
    email: doctor.email,
    username: doctor.username,
    role: 'doctor',
    name: doctor.name,
    role_title: doctor.role_title,
  };

  return jwt.sign(payload, jwtSecret, {
    algorithm: 'HS256',
    expiresIn: jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

/**
 * Verifies and decodes a doctor JWT signed with HS256.
 */
export function verifyDoctorToken(token: string): DoctorTokenPayload {
  const { jwtSecret } = getConfig();
  const decoded = jwt.verify(token, jwtSecret, {
    algorithms: ['HS256'],
  }) as Partial<DoctorTokenPayload>;

  if (
    !decoded ||
    typeof decoded.doctorId !== 'number' ||
    decoded.role !== 'doctor'
  ) {
    throw new UnauthorizedError('Token inválido o expirado.');
  }

  return decoded as DoctorTokenPayload;
}

function recordRecentSession(db: DatabaseSync, doctor: DoctorPublicDTO): void {
  const { maxRecentSessions } = getConfig();
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO recent_sessions (doctor_id, identifier, display_name, role_title, last_login_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(doctor_id) DO UPDATE SET
       identifier = excluded.identifier,
       display_name = excluded.display_name,
       role_title = excluded.role_title,
       last_login_at = excluded.last_login_at`
  ).run(
    doctor.id,
    doctor.username,
    doctor.name,
    doctor.role_title,
    nowIso
  );

  db.prepare(
    `DELETE FROM recent_sessions
     WHERE doctor_id NOT IN (
       SELECT doctor_id
       FROM recent_sessions
       ORDER BY last_login_at DESC, doctor_id DESC
       LIMIT ?
     )`
  ).run(maxRecentSessions);
}

/**
 * Registers a new doctor account, generates a JWT, and records the recent session.
 */
export async function registerDoctor(
  db: DatabaseSync,
  input: RegisterDoctorInput
): Promise<AuthResponseDTO> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const trimmedUsername = input.username.trim();
  const firstName = input.first_name.trim();
  const lastName = input.last_name.trim();
  const roleTitle = input.role_title.trim();
  const fullName = `${firstName} ${lastName}`.trim();

  const existing = db
    .prepare(
      'SELECT id FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?)'
    )
    .get(normalizedEmail, trimmedUsername) as { id: number } | undefined;

  if (existing) {
    throw new ConflictError('El correo electrónico o usuario ya está registrado.');
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_SALT_ROUNDS);

  let insertResult: ReturnType<ReturnType<DatabaseSync['prepare']>['run']>;
  try {
    insertResult = db
      .prepare(
        `INSERT INTO users (email, username, password_hash, role, name, first_name, last_name, role_title)
         VALUES (?, ?, ?, 'doctor', ?, ?, ?, ?)`
      )
      .run(
        normalizedEmail,
        trimmedUsername,
        passwordHash,
        fullName,
        firstName,
        lastName,
        roleTitle
      );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (
      message.includes('UNIQUE constraint failed') ||
      code.includes('SQLITE_CONSTRAINT') ||
      message.includes('SQLITE_CONSTRAINT')
    ) {
      throw new ConflictError('El correo electrónico o usuario ya está registrado.');
    }
    throw err;
  }

  const insertedRow = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(Number(insertResult.lastInsertRowid)) as unknown as UserRow | undefined;

  if (!insertedRow) {
    throw new Error('Failed to load created doctor record');
  }

  const doctor = toDoctorPublicDTO(insertedRow);
  recordRecentSession(db, doctor);
  const token = generateDoctorToken(doctor);

  return { token, doctor };
}

/**
 * Authenticates an active doctor account by username or email (case-insensitive).
 */
export async function loginDoctor(
  db: DatabaseSync,
  input: LoginDoctorInput
): Promise<AuthResponseDTO> {
  const identifier = input.identifier.trim();

  const user = db
    .prepare(
      'SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?)'
    )
    .get(identifier, identifier) as unknown as UserRow | undefined;

  if (!user) {
    throw new UnauthorizedError('Credenciales inválidas.');
  }

  if (user.role !== 'doctor') {
    throw new ForbiddenError(DOCTOR_ONLY_DENIED_MESSAGE);
  }

  const passwordMatches = await bcrypt.compare(input.password, user.password_hash);
  if (!passwordMatches) {
    throw new UnauthorizedError('Credenciales inválidas.');
  }

  const doctor = toDoctorPublicDTO(user);
  recordRecentSession(db, doctor);
  const token = generateDoctorToken(doctor);

  return { token, doctor };
}

/**
 * Lists up to the 3 most recent doctor sessions without sensitive credentials.
 */
export function getRecentSessions(db: DatabaseSync): RecentSessionDTO[] {
  const { maxRecentSessions } = getConfig();
  return db
    .prepare(
      `SELECT doctor_id, identifier, display_name, role_title, last_login_at
       FROM recent_sessions
       ORDER BY last_login_at DESC, doctor_id DESC
       LIMIT ?`
    )
    .all(maxRecentSessions) as unknown as RecentSessionDTO[];
}

/**
 * Removes a doctor from the recent sessions list.
 */
export function removeRecentSession(db: DatabaseSync, doctorId: number): boolean {
  const result = db
    .prepare('DELETE FROM recent_sessions WHERE doctor_id = ?')
    .run(doctorId);
  return Number(result.changes) > 0;
}

/**
 * Retrieves public profile information for a registered doctor by ID.
 */
export function getDoctorById(db: DatabaseSync, doctorId: number): DoctorPublicDTO {
  const row = db
    .prepare("SELECT * FROM users WHERE id = ? AND role = 'doctor'")
    .get(doctorId) as unknown as UserRow | undefined;

  if (!row) {
    throw new NotFoundError('Doctor no encontrado.');
  }

  return toDoctorPublicDTO(row);
}
