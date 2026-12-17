import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { PDFDocument, type PDFFont, StandardFonts, rgb } from 'pdf-lib';
import { NotFoundError } from '../auth/auth.service';
import { BadRequestError } from '../files/file-validator';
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

const WINANSI_EXTENDED_CHARS = new Set([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030,
  0x0160, 0x2039, 0x0152, 0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022,
  0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178,
]);

function toWinAnsiSafe(input: string): string {
  const normalized = input
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '  ')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/≠/g, '!=')
    .replace(/[µμ]/g, 'u')
    .replace(/\u00a0/g, ' ');

  let out = '';
  for (const ch of normalized) {
    if (ch === '\n') {
      out += ch;
      continue;
    }
    const code = ch.codePointAt(0) ?? 32;
    if (
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0xff) ||
      WINANSI_EXTENDED_CHARS.has(code)
    ) {
      out += ch;
    } else {
      out += '?';
    }
  }
  return out;
}

function wrapLineForPdf(
  line: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  if (!line) {
    return [''];
  }

  const words = line.split(/\s+/);
  const result: string[] = [];
  let current = '';

  const pushOversizedWord = (word: string) => {
    let chunk = '';
    for (const ch of word) {
      const candidate = chunk + ch;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        chunk = candidate;
      } else {
        if (chunk) {
          result.push(chunk);
        }
        chunk = ch;
      }
    }
    if (chunk) {
      current = chunk;
    }
  };

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current) {
      result.push(current);
      current = '';
    }

    if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
      current = word;
    } else {
      pushOversizedWord(word);
    }
  }

  if (current) {
    result.push(current);
  }

  return result;
}

function buildSafeDiagnosisFilename(fullName: string, patientId: number, format: 'pdf' | 'txt'): string {
  const slug = fullName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `diagnostico-${slug || 'paciente'}-${patientId}.${format}`;
}

interface DoctorIdentityRow {
  name: string;
  first_name: string | null;
  last_name: string | null;
  role_title: string | null;
}

/**
 * Generates a downloadable diagnosis & clinical notes document in PDF or TXT format.
 */
export async function generatePatientDiagnosisDownload(
  db: DatabaseSync,
  doctorId: number,
  patientId: number,
  format: 'pdf' | 'txt'
): Promise<{ buffer: Buffer; filename: string; mimeType: string }> {
  const detail = getPatientDetail(db, doctorId, patientId);
  const summary = detail.patient.clinical_summary?.trim() || '';
  const notesAppointments = [...detail.appointments]
    .filter((appt) => (appt.notes ?? '').trim().length > 0)
    .sort((a, b) => Date.parse(a.date_time) - Date.parse(b.date_time));

  if (!summary && notesAppointments.length === 0) {
    throw new BadRequestError(
      'El paciente no tiene diagnóstico ni notas clínicas registradas para descargar.',
      'EMPTY_DIAGNOSIS'
    );
  }

  const doctorRow = db
    .prepare('SELECT name, first_name, last_name, role_title FROM users WHERE id = ?')
    .get(doctorId) as unknown as DoctorIdentityRow | undefined;

  const doctorFullName = doctorRow
    ? [doctorRow.first_name?.trim(), doctorRow.last_name?.trim()].filter(Boolean).join(' ') ||
      doctorRow.name
    : `Médico #${doctorId}`;
  const doctorRole = doctorRow?.role_title?.trim() || 'Médico';
  const issuedDate = new Date().toISOString().slice(0, 10);
  const filename = buildSafeDiagnosisFilename(detail.patient.full_name, patientId, format);

  if (format === 'txt') {
    const lines: string[] = [
      'LOCALDOCTORS — DIAGNÓSTICO Y RESUMEN CLÍNICO',
      '==========================================',
      `Fecha de emisión: ${issuedDate}`,
      `Médico tratante: ${doctorFullName} (${doctorRole})`,
      `Paciente: ${detail.patient.full_name}`,
    ];
    if (detail.patient.date_of_birth) {
      lines.push(`Fecha de nacimiento: ${detail.patient.date_of_birth}`);
    }
    if (detail.patient.blood_type) {
      lines.push(`Grupo sanguíneo: ${detail.patient.blood_type}`);
    }
    if (detail.patient.allergies) {
      lines.push(`Alergias: ${detail.patient.allergies}`);
    }

    lines.push('', 'RESUMEN CLÍNICO / DIAGNÓSTICO', '------------------------------');
    lines.push(summary || 'Sin resumen clínico general registrado.');

    if (notesAppointments.length > 0) {
      lines.push('', 'NOTAS CLÍNICAS DE CONSULTAS', '---------------------------');
      for (const appt of notesAppointments) {
        lines.push(`[${appt.date_time}] Motivo: ${appt.reason} (${appt.status})`);
        lines.push((appt.notes ?? '').trim(), '');
      }
    }

    return {
      buffer: Buffer.from(lines.join('\n'), 'utf8'),
      filename,
      mimeType: 'text/plain; charset=utf-8',
    };
  }

  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const marginX = 48;
  const marginTop = 52;
  const marginBottom = 48;
  const maxWidth = pageWidth - marginX * 2;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - marginTop;

  const ensureSpace = (neededHeight: number) => {
    if (y - neededHeight < marginBottom) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - marginTop;
    }
  };

  const drawWrapped = (
    rawText: string,
    options: { font: PDFFont; size: number; color?: ReturnType<typeof rgb>; lineGap?: number }
  ) => {
    const safeText = toWinAnsiSafe(rawText);
    const lineHeight = options.size + (options.lineGap ?? 4);
    for (const paragraph of safeText.split('\n')) {
      const wrappedLines = wrapLineForPdf(paragraph, options.font, options.size, maxWidth);
      for (const line of wrappedLines) {
        ensureSpace(lineHeight);
        if (line.length > 0) {
          page.drawText(line, {
            x: marginX,
            y,
            size: options.size,
            font: options.font,
            color: options.color ?? rgb(0.12, 0.16, 0.22),
          });
        }
        y -= lineHeight;
      }
    }
  };

  drawWrapped('LocalDoctors — Diagnóstico y Resumen Clínico', {
    font: fontBold,
    size: 16,
    color: rgb(0.06, 0.25, 0.42),
    lineGap: 8,
  });
  drawWrapped(`Fecha de emisión: ${issuedDate}`, { font: fontRegular, size: 10, lineGap: 4 });
  drawWrapped(`Médico tratante: ${doctorFullName} (${doctorRole})`, {
    font: fontRegular,
    size: 10,
    lineGap: 4,
  });
  drawWrapped(`Paciente: ${detail.patient.full_name}`, {
    font: fontBold,
    size: 11,
    lineGap: 6,
  });

  const extraMeta = [
    detail.patient.date_of_birth ? `Nacimiento: ${detail.patient.date_of_birth}` : null,
    detail.patient.blood_type ? `Grupo: ${detail.patient.blood_type}` : null,
    detail.patient.allergies ? `Alergias: ${detail.patient.allergies}` : null,
  ].filter(Boolean);
  if (extraMeta.length > 0) {
    drawWrapped(extraMeta.join('  |  '), {
      font: fontRegular,
      size: 9.5,
      color: rgb(0.3, 0.35, 0.42),
      lineGap: 6,
    });
  }

  y -= 6;
  drawWrapped('Resumen Clínico / Diagnóstico', {
    font: fontBold,
    size: 12,
    color: rgb(0.06, 0.25, 0.42),
    lineGap: 6,
  });
  drawWrapped(summary || 'Sin resumen clínico general registrado.', {
    font: fontRegular,
    size: 10.5,
    lineGap: 4,
  });

  if (notesAppointments.length > 0) {
    y -= 8;
    drawWrapped('Notas Clínicas de Consultas', {
      font: fontBold,
      size: 12,
      color: rgb(0.06, 0.25, 0.42),
      lineGap: 6,
    });

    for (const appt of notesAppointments) {
      drawWrapped(`[${appt.date_time}] ${appt.reason} (${appt.status})`, {
        font: fontBold,
        size: 10,
        lineGap: 3,
      });
      drawWrapped((appt.notes ?? '').trim(), {
        font: fontRegular,
        size: 10,
        lineGap: 5,
      });
      y -= 4;
    }
  }

  const pdfBytes = await pdfDoc.save();
  return {
    buffer: Buffer.from(pdfBytes),
    filename,
    mimeType: 'application/pdf',
  };
}
