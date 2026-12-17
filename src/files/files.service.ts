import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { Express, Response } from 'express';
import 'multer';
import yazl from 'yazl';
import {
  BadRequestError,
  type ValidatedFileMeta,
  assertConfinedPath,
  resolveUniqueFilePath,
  validateUploadedFile,
  validateUploadedFileOnDisk,
} from './file-validator';

export class NotFoundError extends Error {
  public readonly statusCode = 404;
  public readonly code: string;

  constructor(message: string, code = 'NOT_FOUND') {
    super(message);
    this.name = 'NotFoundError';
    this.code = code;
  }
}

export interface PatientFileDTO {
  id: number;
  patient_id: number;
  original_name: string;
  stored_name: string;
  relative_path: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  file_date: string;
  created_at: string;
}

export interface DoctorGuideDTO {
  id: number;
  title: string;
  category: string;
  original_name: string;
  stored_name: string;
  relative_path: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  file_date: string;
  created_at: string;
}

interface PatientFileRow {
  id: number;
  patient_id: number;
  original_name: string;
  stored_name: string;
  relative_path: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  file_date: string;
  created_at: string;
}

interface DoctorGuideRow {
  id: number;
  title: string;
  category: string;
  original_name: string;
  stored_name: string;
  relative_path: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  file_date: string;
  created_at: string;
}

const PATIENT_FILE_SELECT = `
  SELECT
    id,
    patient_id,
    original_name,
    stored_name,
    relative_path,
    mime_type,
    extension,
    size_bytes,
    file_date,
    created_at
  FROM patient_files
`;

const DOCTOR_GUIDE_SELECT = `
  SELECT
    id,
    title,
    category,
    original_name,
    stored_name,
    relative_path,
    mime_type,
    extension,
    size_bytes,
    file_date,
    created_at
  FROM doctor_guides
`;

function mapPatientFileRow(row: PatientFileRow): PatientFileDTO {
  return {
    id: Number(row.id),
    patient_id: Number(row.patient_id),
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

function mapDoctorGuideRow(row: DoctorGuideRow): DoctorGuideDTO {
  return {
    id: Number(row.id),
    title: row.title,
    category: row.category,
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

function normalizeFileDate(rawDate?: string): string {
  const trimmed = rawDate?.trim();
  if (!trimmed) {
    return new Date().toISOString().slice(0, 10);
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new BadRequestError(
      'La fecha del archivo debe tener el formato YYYY-MM-DD.',
      'INVALID_FILE_DATE'
    );
  }

  const parsed = new Date(`${trimmed}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
    throw new BadRequestError('La fecha del archivo no es válida.', 'INVALID_FILE_DATE');
  }

  return trimmed;
}

function assertOwnedActivePatient(db: DatabaseSync, doctorId: number, patientId: number): void {
  const patient = db
    .prepare(
      `SELECT id
       FROM patients
       WHERE id = ? AND assigned_doctor_id = ? AND deleted_at IS NULL`
    )
    .get(patientId, doctorId) as unknown as { id: number } | undefined;

  if (!patient) {
    throw new NotFoundError('Paciente no encontrado.');
  }
}

function toPosixRelativePath(rootDir: string, targetPath: string): string {
  const confined = assertConfinedPath(rootDir, targetPath);
  return path.relative(path.resolve(rootDir), confined).split(path.sep).join('/');
}

function resolveStoredFilePath(storageDir: string, relativePath: string): string {
  const normalizedSegments = relativePath.split('/').filter(Boolean);
  return assertConfinedPath(storageDir, path.join(storageDir, ...normalizedSegments));
}

function moveFileIntoTarget(sourcePath: string, targetPath: string): void {
  try {
    fs.renameSync(sourcePath, targetPath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'EXDEV') {
      throw err;
    }
    fs.copyFileSync(sourcePath, targetPath);
    fs.rmSync(sourcePath, { force: true });
  }
}

function persistUploadedFile(
  targetDir: string,
  file: Express.Multer.File,
  persistRecord: (
    validated: ValidatedFileMeta,
    sizeBytes: number,
    storedName: string,
    fullPath: string
  ) => number
): number {
  if (file.path) {
    const sizeBytes =
      typeof file.size === 'number' && file.size >= 0 ? file.size : fs.statSync(file.path).size;
    const validated = validateUploadedFileOnDisk(
      file.path,
      file.originalname,
      sizeBytes,
      file.mimetype
    );
    fs.mkdirSync(targetDir, { recursive: true });
    const { storedName, fullPath } = resolveUniqueFilePath(targetDir, validated.safeOriginalName);
    moveFileIntoTarget(file.path, fullPath);

    try {
      return persistRecord(validated, sizeBytes, storedName, fullPath);
    } catch (error) {
      if (fs.existsSync(fullPath)) {
        fs.rmSync(fullPath, { force: true });
      }
      throw error;
    }
  }

  if (file.buffer) {
    const validated = validateUploadedFile(file.originalname, file.buffer, file.mimetype);
    const sizeBytes = file.buffer.length;
    fs.mkdirSync(targetDir, { recursive: true });
    const { storedName, fullPath } = resolveUniqueFilePath(targetDir, validated.safeOriginalName);
    fs.writeFileSync(fullPath, file.buffer);

    try {
      return persistRecord(validated, sizeBytes, storedName, fullPath);
    } catch (error) {
      if (fs.existsSync(fullPath)) {
        fs.rmSync(fullPath, { force: true });
      }
      throw error;
    }
  }

  throw new BadRequestError('El archivo no puede estar vacío.', 'EMPTY_FILE');
}

/**
 * Validates and saves a clinical file to disk for a doctor's patient, storing only metadata in SQLite.
 */
export function savePatientFile(
  db: DatabaseSync,
  storageDir: string,
  doctorId: number,
  patientId: number,
  file: Express.Multer.File,
  fileDate?: string
): PatientFileDTO {
  assertOwnedActivePatient(db, doctorId, patientId);
  const normalizedDate = normalizeFileDate(fileDate);

  const patientDir = assertConfinedPath(
    storageDir,
    path.join(storageDir, 'doctors', String(doctorId), 'patients', String(patientId))
  );

  const insertedId = persistUploadedFile(
    patientDir,
    file,
    (validated, sizeBytes, storedName, fullPath) => {
      const relativePath = toPosixRelativePath(storageDir, fullPath);
      const result = db
        .prepare(
          `INSERT INTO patient_files (
             patient_id,
             doctor_id,
             original_name,
             stored_name,
             relative_path,
             mime_type,
             extension,
             size_bytes,
             file_date
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          patientId,
          doctorId,
          validated.safeOriginalName,
          storedName,
          relativePath,
          validated.mimeType,
          validated.extension,
          sizeBytes,
          normalizedDate
        );
      return Number(result.lastInsertRowid);
    }
  );

  const created = db
    .prepare(`${PATIENT_FILE_SELECT} WHERE id = ? AND patient_id = ? AND doctor_id = ?`)
    .get(insertedId, patientId, doctorId) as unknown as PatientFileRow | undefined;

  if (!created) {
    throw new Error('No se pudo recuperar el archivo guardado.');
  }

  return mapPatientFileRow(created);
}

/**
 * Lists all patient files belonging strictly to the authenticated doctor and active patient.
 */
export function listPatientFiles(
  db: DatabaseSync,
  doctorId: number,
  patientId: number
): PatientFileDTO[] {
  assertOwnedActivePatient(db, doctorId, patientId);

  const rows = db
    .prepare(
      `${PATIENT_FILE_SELECT}
       WHERE patient_id = ? AND doctor_id = ?
       ORDER BY file_date DESC, id DESC`
    )
    .all(patientId, doctorId) as unknown as PatientFileRow[];

  return rows.map(mapPatientFileRow);
}

/**
 * Resolves a single patient file for download after verifying ownership and confined disk presence.
 */
export function getPatientFileForDownload(
  db: DatabaseSync,
  storageDir: string,
  doctorId: number,
  patientId: number,
  fileId: number
): { fullPath: string; file: PatientFileDTO } {
  assertOwnedActivePatient(db, doctorId, patientId);

  const row = db
    .prepare(
      `${PATIENT_FILE_SELECT}
       WHERE id = ? AND patient_id = ? AND doctor_id = ?`
    )
    .get(fileId, patientId, doctorId) as unknown as PatientFileRow | undefined;

  if (!row) {
    throw new NotFoundError('Archivo del paciente no encontrado.');
  }

  const fullPath = resolveStoredFilePath(storageDir, row.relative_path);
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    throw new NotFoundError('El archivo no existe en el almacenamiento local.');
  }

  return { fullPath, file: mapPatientFileRow(row) };
}

/**
 * Deletes a patient file record and removes the corresponding file from local disk.
 */
export function deletePatientFile(
  db: DatabaseSync,
  storageDir: string,
  doctorId: number,
  patientId: number,
  fileId: number
): void {
  assertOwnedActivePatient(db, doctorId, patientId);

  const row = db
    .prepare(
      `${PATIENT_FILE_SELECT}
       WHERE id = ? AND patient_id = ? AND doctor_id = ?`
    )
    .get(fileId, patientId, doctorId) as unknown as PatientFileRow | undefined;

  if (!row) {
    throw new NotFoundError('Archivo del paciente no encontrado.');
  }

  const fullPath = resolveStoredFilePath(storageDir, row.relative_path);
  db.prepare('DELETE FROM patient_files WHERE id = ? AND patient_id = ? AND doctor_id = ?').run(
    fileId,
    patientId,
    doctorId
  );

  if (fs.existsSync(fullPath)) {
    fs.rmSync(fullPath, { force: true });
  }
}

/**
 * Streams a ZIP archive containing all valid files in a doctor's patient folder using yazl.
 */
export async function streamPatientZip(
  db: DatabaseSync,
  storageDir: string,
  doctorId: number,
  patientId: number,
  res: Response
): Promise<void> {
  assertOwnedActivePatient(db, doctorId, patientId);

  const rows = db
    .prepare(
      `${PATIENT_FILE_SELECT}
       WHERE patient_id = ? AND doctor_id = ?
       ORDER BY file_date DESC, id DESC`
    )
    .all(patientId, doctorId) as unknown as PatientFileRow[];

  const patientDir = assertConfinedPath(
    storageDir,
    path.join(storageDir, 'doctors', String(doctorId), 'patients', String(patientId))
  );

  const validFiles: Array<{ fullPath: string; entryName: string }> = [];
  const usedEntryNames = new Set<string>();

  for (const row of rows) {
    const fullPath = resolveStoredFilePath(storageDir, row.relative_path);
    assertConfinedPath(patientDir, fullPath);

    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      let entryName = row.stored_name;
      if (usedEntryNames.has(entryName)) {
        const parsed = path.parse(entryName);
        entryName = `${parsed.name}_${row.id}${parsed.ext}`;
      }
      usedEntryNames.add(entryName);
      validFiles.push({ fullPath, entryName });
    }
  }

  if (validFiles.length === 0) {
    throw new NotFoundError(
      'El paciente no tiene archivos en su expediente.',
      'EMPTY_PATIENT_FOLDER'
    );
  }

  res.status(200);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="expediente-paciente-${patientId}.zip"`
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const zipfile = new yazl.ZipFile();
  for (const item of validFiles) {
    zipfile.addFile(item.fullPath, item.entryName);
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;

    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    const fail = (err: unknown) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    };

    zipfile.outputStream.on('error', fail);
    res.on('error', fail);
    res.on('finish', finish);
    res.on('close', finish);

    zipfile.outputStream.pipe(res);
    zipfile.end();
  });
}

/**
 * Validates and saves a personal clinical guide for the authenticated doctor.
 */
export function saveDoctorGuide(
  db: DatabaseSync,
  storageDir: string,
  doctorId: number,
  file: Express.Multer.File,
  meta: { title?: string; category?: string; fileDate?: string }
): DoctorGuideDTO {
  const normalizedDate = normalizeFileDate(meta.fileDate);
  const rawTitle = meta.title?.trim();
  const category = (meta.category?.trim() || 'General').slice(0, 80);

  const guidesDir = assertConfinedPath(
    storageDir,
    path.join(storageDir, 'doctors', String(doctorId), 'guides')
  );

  const insertedId = persistUploadedFile(
    guidesDir,
    file,
    (validated, sizeBytes, storedName, fullPath) => {
      const title = (
        rawTitle ||
        path.parse(validated.safeOriginalName).name ||
        validated.safeOriginalName
      ).slice(0, 200);
      const relativePath = toPosixRelativePath(storageDir, fullPath);
      const result = db
        .prepare(
          `INSERT INTO doctor_guides (
             doctor_id,
             title,
             category,
             original_name,
             stored_name,
             relative_path,
             mime_type,
             extension,
             size_bytes,
             file_date
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          doctorId,
          title,
          category,
          validated.safeOriginalName,
          storedName,
          relativePath,
          validated.mimeType,
          validated.extension,
          sizeBytes,
          normalizedDate
        );
      return Number(result.lastInsertRowid);
    }
  );

  const created = db
    .prepare(`${DOCTOR_GUIDE_SELECT} WHERE id = ? AND doctor_id = ?`)
    .get(insertedId, doctorId) as unknown as DoctorGuideRow | undefined;

  if (!created) {
    throw new Error('No se pudo recuperar la guía guardada.');
  }

  return mapDoctorGuideRow(created);
}

/**
 * Lists personal clinical guides belonging to the authenticated doctor, optionally filtered by category.
 */
export function listDoctorGuides(
  db: DatabaseSync,
  doctorId: number,
  category?: string
): DoctorGuideDTO[] {
  const trimmedCategory = category?.trim();
  const conditions = ['doctor_id = ?'];
  const params: SQLInputValue[] = [doctorId];

  if (trimmedCategory) {
    conditions.push('LOWER(category) = LOWER(?)');
    params.push(trimmedCategory);
  }

  const rows = db
    .prepare(
      `${DOCTOR_GUIDE_SELECT}
       WHERE ${conditions.join(' AND ')}
       ORDER BY file_date DESC, id DESC`
    )
    .all(...params) as unknown as DoctorGuideRow[];

  return rows.map(mapDoctorGuideRow);
}

/**
 * Resolves a doctor's personal clinical guide for download after verifying ownership and disk presence.
 */
export function getDoctorGuideForDownload(
  db: DatabaseSync,
  storageDir: string,
  doctorId: number,
  guideId: number
): { fullPath: string; guide: DoctorGuideDTO } {
  const row = db
    .prepare(`${DOCTOR_GUIDE_SELECT} WHERE id = ? AND doctor_id = ?`)
    .get(guideId, doctorId) as unknown as DoctorGuideRow | undefined;

  if (!row) {
    throw new NotFoundError('Guía clínica no encontrada.');
  }

  const fullPath = resolveStoredFilePath(storageDir, row.relative_path);
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    throw new NotFoundError('El archivo de la guía no existe en el almacenamiento local.');
  }

  return { fullPath, guide: mapDoctorGuideRow(row) };
}

/**
 * Deletes a doctor's personal clinical guide record and removes its local file.
 */
export function deleteDoctorGuide(
  db: DatabaseSync,
  storageDir: string,
  doctorId: number,
  guideId: number
): void {
  const row = db
    .prepare(`${DOCTOR_GUIDE_SELECT} WHERE id = ? AND doctor_id = ?`)
    .get(guideId, doctorId) as unknown as DoctorGuideRow | undefined;

  if (!row) {
    throw new NotFoundError('Guía clínica no encontrada.');
  }

  const fullPath = resolveStoredFilePath(storageDir, row.relative_path);
  db.prepare('DELETE FROM doctor_guides WHERE id = ? AND doctor_id = ?').run(guideId, doctorId);

  if (fs.existsSync(fullPath)) {
    fs.rmSync(fullPath, { force: true });
  }
}
