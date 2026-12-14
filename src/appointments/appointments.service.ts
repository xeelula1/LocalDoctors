import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { CreateAppointmentInput, UpdateAppointmentInput } from './appointments.schemas';

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export interface AppointmentDTO {
  id: number;
  patient_id: number;
  patient_name: string;
  patient_blood_type: string | null;
  patient_allergies: string | null;
  doctor_id: number;
  date_time: string;
  duration_minutes: number;
  status: string;
  reason: string;
  notes: string | null;
  reminder_dismissed: number;
  created_at: string;
  updated_at: string | null;
}

interface AppointmentRow {
  id: number;
  patient_id: number;
  patient_name: string;
  patient_blood_type: string | null;
  patient_allergies: string | null;
  doctor_id: number;
  date_time: string;
  duration_minutes: number;
  status: string;
  reason: string;
  notes: string | null;
  reminder_dismissed: number;
  created_at: string;
  updated_at: string | null;
}

const APPOINTMENT_SELECT = `
  SELECT a.id,
         a.patient_id,
         p.full_name AS patient_name,
         p.blood_type AS patient_blood_type,
         p.allergies AS patient_allergies,
         a.doctor_id,
         a.date_time,
         a.duration_minutes,
         a.status,
         a.reason,
         a.notes,
         a.reminder_dismissed,
         a.created_at,
         a.updated_at
  FROM appointments a
  JOIN patients p ON a.patient_id = p.id
`;

function mapAppointmentRow(row: AppointmentRow): AppointmentDTO {
  return {
    id: Number(row.id),
    patient_id: Number(row.patient_id),
    patient_name: row.patient_name,
    patient_blood_type: row.patient_blood_type ?? null,
    patient_allergies: row.patient_allergies ?? null,
    doctor_id: Number(row.doctor_id),
    date_time: row.date_time,
    duration_minutes: Number(row.duration_minutes),
    status: row.status,
    reason: row.reason,
    notes: row.notes ?? null,
    reminder_dismissed: Number(row.reminder_dismissed),
    created_at: row.created_at,
    updated_at: row.updated_at ?? null,
  };
}

function getOwnedAppointmentById(
  db: DatabaseSync,
  doctorId: number,
  appointmentId: number
): AppointmentDTO | null {
  const row = db
    .prepare(
      `
      ${APPOINTMENT_SELECT}
      WHERE a.id = ?
        AND a.doctor_id = ?
        AND p.deleted_at IS NULL
    `
    )
    .get(appointmentId, doctorId) as unknown as AppointmentRow | undefined;

  return row ? mapAppointmentRow(row) : null;
}

/**
 * Lists appointments owned by the authenticated doctor, filtered by scope and optional patientId.
 */
export function listAppointments(
  db: DatabaseSync,
  doctorId: number,
  filters: { scope?: 'pending' | 'history' | 'all'; patientId?: number }
): AppointmentDTO[] {
  const scope = filters.scope ?? 'all';
  const conditions: string[] = ['a.doctor_id = ?', 'p.deleted_at IS NULL'];
  const params: SQLInputValue[] = [doctorId];

  if (scope === 'pending') {
    conditions.push("a.status IN ('scheduled', 'confirmed', 'in_progress')");
  } else if (scope === 'history') {
    conditions.push("a.status IN ('completed', 'cancelled')");
  }

  if (filters.patientId !== undefined) {
    conditions.push('a.patient_id = ?');
    params.push(filters.patientId);
  }

  const orderDirection = scope === 'pending' ? 'ASC' : 'DESC';

  const rows = db
    .prepare(
      `
      ${APPOINTMENT_SELECT}
      WHERE ${conditions.join(' AND ')}
      ORDER BY a.date_time ${orderDirection}, a.id ${orderDirection}
    `
    )
    .all(...params) as unknown as AppointmentRow[];

  return rows.map(mapAppointmentRow);
}

/**
 * Creates an appointment after verifying that the patient belongs to the authenticated doctor.
 */
export function createAppointment(
  db: DatabaseSync,
  doctorId: number,
  input: CreateAppointmentInput
): AppointmentDTO {
  const ownedPatient = db
    .prepare(
      `
      SELECT id
      FROM patients
      WHERE id = ?
        AND assigned_doctor_id = ?
        AND deleted_at IS NULL
    `
    )
    .get(input.patient_id, doctorId) as unknown as { id: number } | undefined;

  if (!ownedPatient) {
    throw new NotFoundError('Paciente no encontrado o no asignado al doctor.');
  }

  const result = db
    .prepare(
      `
      INSERT INTO appointments (
        patient_id,
        doctor_id,
        date_time,
        duration_minutes,
        status,
        reason,
        notes,
        reminder_dismissed,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL)
    `
    )
    .run(
      input.patient_id,
      doctorId,
      input.date_time,
      input.duration_minutes,
      input.status,
      input.reason,
      input.notes ?? null
    );

  const created = getOwnedAppointmentById(db, doctorId, Number(result.lastInsertRowid));
  if (!created) {
    throw new Error('No se pudo recuperar la cita creada.');
  }
  return created;
}

/**
 * Updates an appointment owned by the doctor. Notes remain editable even after completion.
 */
export function updateAppointment(
  db: DatabaseSync,
  doctorId: number,
  appointmentId: number,
  input: UpdateAppointmentInput
): AppointmentDTO {
  const existing = getOwnedAppointmentById(db, doctorId, appointmentId);
  if (!existing) {
    throw new NotFoundError('Cita no encontrada.');
  }

  const updates: string[] = [];
  const values: SQLInputValue[] = [];

  if (input.date_time !== undefined) {
    updates.push('date_time = ?');
    values.push(input.date_time);
  }
  if (input.duration_minutes !== undefined) {
    updates.push('duration_minutes = ?');
    values.push(input.duration_minutes);
  }
  if (input.status !== undefined) {
    updates.push('status = ?');
    values.push(input.status);
  }
  if (input.reason !== undefined) {
    updates.push('reason = ?');
    values.push(input.reason);
  }
  if (input.notes !== undefined) {
    updates.push('notes = ?');
    values.push(input.notes);
  }

  if (updates.length === 0) {
    return existing;
  }

  updates.push("updated_at = datetime('now')");
  values.push(appointmentId, doctorId);

  db.prepare(
    `
    UPDATE appointments
    SET ${updates.join(', ')}
    WHERE id = ?
      AND doctor_id = ?
  `
  ).run(...values);

  const updated = getOwnedAppointmentById(db, doctorId, appointmentId);
  if (!updated) {
    throw new NotFoundError('Cita no encontrada.');
  }
  return updated;
}
