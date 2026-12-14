import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { NotFoundError } from '../auth/auth.service';
import type { CreatePatientInput, UpdatePatientInput } from './patients.schemas';

export { NotFoundError };

export interface PatientListItemDTO {
  id: number;
  full_name: string;
  date_of_birth: string | null;
  gender: string | null;
  blood_type: string | null;
  allergies: string | null;
  email: string | null;
  phone: string | null;
  emergency_contact: string | null;
  emergency_phone: string | null;
  clinical_summary: string | null;
  created_at: string;
  last_appointment_at: string | null;
  last_appointment_reason: string | null;
  next_appointment_at: string | null;
  appointments_count: number;
  files_count: number;
}

export interface AppointmentDTO {
  id: number;
  patient_id: number;
  doctor_id: number;
  date_time: string;
  duration_minutes: number;
  status: 'scheduled' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled';
  reason: string;
  notes: string | null;
  reminder_dismissed: boolean;
  created_at: string;
  updated_at: string | null;
}

export interface PatientFileDTO {
  id: number;
  patient_id: number;
  doctor_id: number;
  original_name: string;
  stored_name: string;
  relative_path: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  file_date: string;
  created_at: string;
}

export interface PatientDetailDTO {
  patient: PatientListItemDTO;
  appointments: AppointmentDTO[];
  files: PatientFileDTO[];
}

interface PatientListRow {
  id: number;
  full_name: string;
  date_of_birth: string | null;
  gender: string | null;
  blood_type: string | null;
  allergies: string | null;
  email: string | null;
  phone: string | null;
  emergency_contact: string | null;
  emergency_phone: string | null;
  clinical_summary: string | null;
  created_at: string;
  last_appointment_at: string | null;
  last_appointment_reason: string | null;
  next_appointment_at: string | null;
  appointments_count: number;
  files_count: number;
}

interface AppointmentRow {
  id: number;
  patient_id: number;
  doctor_id: number;
  date_time: string;
  duration_minutes: number;
  status: 'scheduled' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled';
  reason: string;
  notes: string | null;
  reminder_dismissed: number;
  created_at: string;
  updated_at: string | null;
}

interface PatientFileRow {
  id: number;
  patient_id: number;
  doctor_id: number;
  original_name: string;
  stored_name: string;
  relative_path: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  file_date: string;
  created_at: string;
}

const PATIENT_NOT_FOUND_MESSAGE = 'Paciente no encontrado.';

const BASE_PATIENT_SELECT = `
  SELECT
    p.id,
    p.full_name,
    p.date_of_birth,
    p.gender,
    p.blood_type,
    p.allergies,
    p.email,
    p.phone,
    p.emergency_contact,
    p.emergency_phone,
    p.clinical_summary,
    p.created_at,
    (
      SELECT a.date_time
      FROM appointments a
      WHERE a.patient_id = p.id
        AND a.doctor_id = p.assigned_doctor_id
        AND a.status != 'cancelled'
        AND (a.status = 'completed' OR datetime(a.date_time) <= datetime('now'))
      ORDER BY datetime(a.date_time) DESC, a.id DESC
      LIMIT 1
    ) AS last_appointment_at,
    (
      SELECT a.reason
      FROM appointments a
      WHERE a.patient_id = p.id
        AND a.doctor_id = p.assigned_doctor_id
        AND a.status != 'cancelled'
        AND (a.status = 'completed' OR datetime(a.date_time) <= datetime('now'))
      ORDER BY datetime(a.date_time) DESC, a.id DESC
      LIMIT 1
    ) AS last_appointment_reason,
    (
      SELECT a.date_time
      FROM appointments a
      WHERE a.patient_id = p.id
        AND a.doctor_id = p.assigned_doctor_id
        AND a.status IN ('scheduled', 'confirmed', 'in_progress')
        AND datetime(a.date_time) > datetime('now')
      ORDER BY datetime(a.date_time) ASC, a.id ASC
      LIMIT 1
    ) AS next_appointment_at,
    (
      SELECT COUNT(*)
      FROM appointments a
      WHERE a.patient_id = p.id
        AND a.doctor_id = p.assigned_doctor_id
    ) AS appointments_count,
    (
      SELECT COUNT(*)
      FROM patient_files f
      WHERE f.patient_id = p.id
        AND f.doctor_id = p.assigned_doctor_id
    ) AS files_count
  FROM patients p
`;

function normalizeNullableString(value: string | null | undefined): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function mapPatientRow(row: PatientListRow): PatientListItemDTO {
  return {
    id: Number(row.id),
    full_name: row.full_name,
    date_of_birth: row.date_of_birth,
    gender: row.gender,
    blood_type: row.blood_type,
    allergies: row.allergies,
    email: row.email,
    phone: row.phone,
    emergency_contact: row.emergency_contact,
    emergency_phone: row.emergency_phone,
    clinical_summary: row.clinical_summary,
    created_at: row.created_at,
    last_appointment_at: row.last_appointment_at,
    last_appointment_reason: row.last_appointment_reason,
    next_appointment_at: row.next_appointment_at,
    appointments_count: Number(row.appointments_count),
    files_count: Number(row.files_count),
  };
}

function mapAppointmentRow(row: AppointmentRow): AppointmentDTO {
  return {
    id: Number(row.id),
    patient_id: Number(row.patient_id),
    doctor_id: Number(row.doctor_id),
    date_time: row.date_time,
    duration_minutes: Number(row.duration_minutes),
    status: row.status,
    reason: row.reason,
    notes: row.notes,
    reminder_dismissed: Boolean(row.reminder_dismissed),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapPatientFileRow(row: PatientFileRow): PatientFileDTO {
  return {
    id: Number(row.id),
    patient_id: Number(row.patient_id),
    doctor_id: Number(row.doctor_id),
    original_name: row.original_name,
    stored_name: row.stored_name,
    relative_path: row.relative_path,
    mime_type: row.mime_type,
    extension: row.extension,
    size_bytes: Number(row.size_bytes),
    file_date: row.file_date,
    created_at: row.created_at,
  };
}

function findOwnedPatientItem(
  db: DatabaseSync,
  doctorId: number,
  patientId: number
): PatientListItemDTO {
  const row = db
    .prepare(
      `${BASE_PATIENT_SELECT}
       WHERE p.id = ? AND p.assigned_doctor_id = ? AND p.deleted_at IS NULL`
    )
    .get(patientId, doctorId) as unknown as PatientListRow | undefined;

  if (!row) {
    throw new NotFoundError(PATIENT_NOT_FOUND_MESSAGE);
  }

  return mapPatientRow(row);
}

/**
 * Lists active patients owned by the authenticated doctor, optionally filtered by name (?q=).
 */
export function listPatientsByDoctor(
  db: DatabaseSync,
  doctorId: number,
  query?: string
): PatientListItemDTO[] {
  const trimmedQuery = query?.trim();

  if (trimmedQuery && trimmedQuery.length > 0) {
    const likePattern = `%${escapeLikePattern(trimmedQuery.toLowerCase())}%`;
    const rows = db
      .prepare(
        `${BASE_PATIENT_SELECT}
         WHERE p.assigned_doctor_id = ?
           AND p.deleted_at IS NULL
           AND LOWER(p.full_name) LIKE ? ESCAPE '\\'
         ORDER BY p.full_name COLLATE NOCASE ASC, p.id DESC`
      )
      .all(doctorId, likePattern) as unknown as PatientListRow[];

    return rows.map(mapPatientRow);
  }

  const rows = db
    .prepare(
      `${BASE_PATIENT_SELECT}
       WHERE p.assigned_doctor_id = ?
         AND p.deleted_at IS NULL
       ORDER BY p.full_name COLLATE NOCASE ASC, p.id DESC`
    )
    .all(doctorId) as unknown as PatientListRow[];

  return rows.map(mapPatientRow);
}

/**
 * Creates a patient directly under the authenticated doctor without creating any user account.
 */
export function createPatient(
  db: DatabaseSync,
  doctorId: number,
  input: CreatePatientInput
): PatientListItemDTO {
  const result = db
    .prepare(
      `INSERT INTO patients (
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
        assigned_doctor_id
      ) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.full_name.trim(),
      normalizeNullableString(input.email),
      normalizeNullableString(input.phone),
      normalizeNullableString(input.date_of_birth),
      normalizeNullableString(input.gender),
      normalizeNullableString(input.blood_type),
      normalizeNullableString(input.allergies),
      normalizeNullableString(input.emergency_contact),
      normalizeNullableString(input.emergency_phone),
      normalizeNullableString(input.clinical_summary),
      doctorId
    );

  return findOwnedPatientItem(db, doctorId, Number(result.lastInsertRowid));
}

/**
 * Returns full patient detail including appointment history and clinical files for the owning doctor.
 */
export function getPatientDetail(
  db: DatabaseSync,
  doctorId: number,
  patientId: number
): PatientDetailDTO {
  const patient = findOwnedPatientItem(db, doctorId, patientId);

  const appointmentRows = db
    .prepare(
      `SELECT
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
       FROM appointments
       WHERE patient_id = ? AND doctor_id = ?
       ORDER BY datetime(date_time) DESC, id DESC`
    )
    .all(patientId, doctorId) as unknown as AppointmentRow[];

  const fileRows = db
    .prepare(
      `SELECT
         id,
         patient_id,
         doctor_id,
         original_name,
         stored_name,
         relative_path,
         mime_type,
         extension,
         size_bytes,
         file_date,
         created_at
       FROM patient_files
       WHERE patient_id = ? AND doctor_id = ?
       ORDER BY file_date DESC, id DESC`
    )
    .all(patientId, doctorId) as unknown as PatientFileRow[];

  return {
    patient,
    appointments: appointmentRows.map(mapAppointmentRow),
    files: fileRows.map(mapPatientFileRow),
  };
}

/**
 * Updates mutable patient fields strictly scoped to the owning doctor.
 */
export function updatePatient(
  db: DatabaseSync,
  doctorId: number,
  patientId: number,
  input: UpdatePatientInput
): PatientListItemDTO {
  findOwnedPatientItem(db, doctorId, patientId);

  const fields: string[] = [];
  const values: SQLInputValue[] = [];

  if (input.full_name !== undefined) {
    fields.push('full_name = ?');
    values.push(input.full_name.trim());
  }

  const nullableFields: Array<
    [
      keyof Pick<
        UpdatePatientInput,
        | 'date_of_birth'
        | 'gender'
        | 'blood_type'
        | 'allergies'
        | 'email'
        | 'phone'
        | 'emergency_contact'
        | 'emergency_phone'
        | 'clinical_summary'
      >,
      string,
    ]
  > = [
    ['date_of_birth', 'date_of_birth'],
    ['gender', 'gender'],
    ['blood_type', 'blood_type'],
    ['allergies', 'allergies'],
    ['email', 'email'],
    ['phone', 'phone'],
    ['emergency_contact', 'emergency_contact'],
    ['emergency_phone', 'emergency_phone'],
    ['clinical_summary', 'clinical_summary'],
  ];

  for (const [key, column] of nullableFields) {
    if (input[key] !== undefined) {
      fields.push(`${column} = ?`);
      values.push(normalizeNullableString(input[key]));
    }
  }

  if (fields.length > 0) {
    values.push(patientId, doctorId);
    db.prepare(
      `UPDATE patients
       SET ${fields.join(', ')}
       WHERE id = ? AND assigned_doctor_id = ? AND deleted_at IS NULL`
    ).run(...values);
  }

  return findOwnedPatientItem(db, doctorId, patientId);
}

/**
 * Soft-deletes a patient belonging to the authenticated doctor.
 */
export function softDeletePatient(
  db: DatabaseSync,
  doctorId: number,
  patientId: number
): void {
  const result = db
    .prepare(
      `UPDATE patients
       SET deleted_at = datetime('now')
       WHERE id = ? AND assigned_doctor_id = ? AND deleted_at IS NULL`
    )
    .run(patientId, doctorId);

  if (Number(result.changes) === 0) {
    throw new NotFoundError(PATIENT_NOT_FOUND_MESSAGE);
  }
}
