import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import type { Response } from 'express';
import JSZip from 'jszip';
import jwt from 'jsonwebtoken';
import yazl from 'yazl';
import { z } from 'zod';
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  type DoctorPublicDTO,
  type DoctorTokenPayload,
} from '../auth/auth.service';
import { getConfig } from '../config';
import {
  BadRequestError,
  MAX_FILE_SIZE_BYTES,
  PayloadTooLargeError,
  assertConfinedPath,
  readFileHeaderBytes,
  resolveUniqueFilePath,
  sanitizeFileName,
  validateUploadedFileOnDisk,
} from '../files/file-validator';

export const BACKUP_FORMAT_VERSION = 'localdoctors-backup-v1';
export const BACKUP_FORMAT = 'localdoctors-backup';
export const BACKUP_VERSION = '2.1';
export const MAX_UNCOMPRESSED_BACKUP_BYTES = 1024 * 1024 * 1024; // 1 GiB
const MAX_MANIFEST_BYTES = 50 * 1024 * 1024; // 50 MB

export interface RestoreBackupSummary {
  patients_restored: number;
  appointments_restored: number;
  recipe_templates_restored: number;
  patient_recipes_restored: number;
  patient_files_restored: number;
  doctor_guides_restored: number;
}

export interface RestoreBackupResponseDTO {
  token: string;
  doctor: DoctorPublicDTO;
  summary: RestoreBackupSummary;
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

interface PatientRow {
  id: number;
  full_name: string;
  email: string | null;
  phone: string | null;
  date_of_birth: string | null;
  gender: string | null;
  blood_type: string | null;
  allergies: string | null;
  emergency_contact: string | null;
  emergency_phone: string | null;
  clinical_summary: string | null;
  created_at: string;
  deleted_at: string | null;
}

interface AppointmentRow {
  id: number;
  patient_id: number;
  date_time: string;
  duration_minutes: number;
  status: 'scheduled' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled';
  reason: string;
  notes: string | null;
  reminder_dismissed: number;
  created_at: string;
  updated_at: string | null;
}

interface RecipeTemplateRow {
  id: number;
  name: string;
  file_type: 'pdf' | 'docx';
  original_name: string;
  relative_path: string;
  margins_json: string;
  is_active: number;
  created_at: string;
}

interface PatientRecipeRow {
  id: number;
  patient_id: number;
  appointment_id: number | null;
  template_id: number | null;
  patient_name: string;
  recipe_text: string;
  file_type: 'pdf' | 'docx';
  original_name: string;
  relative_path: string;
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

const manifestDoctorSchema = z.object({
  id: z.number().int().positive(),
  email: z.string().email(),
  username: z.string().min(1).nullable().optional(),
  password_hash: z
    .string()
    .regex(/^\$2[aby]\$(10|11|12)\$[./A-Za-z0-9]{53}$/),
  role: z.literal('doctor'),
  name: z.string().min(1),
  first_name: z.string().nullable().optional(),
  last_name: z.string().nullable().optional(),
  role_title: z.string().nullable().optional(),
  created_at: z.string().min(1).optional(),
});

const manifestPatientSchema = z.object({
  id: z.number().int().positive(),
  full_name: z.string().min(1),
  email: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  date_of_birth: z.string().nullable().optional(),
  gender: z.string().nullable().optional(),
  blood_type: z.string().nullable().optional(),
  allergies: z.string().nullable().optional(),
  emergency_contact: z.string().nullable().optional(),
  emergency_phone: z.string().nullable().optional(),
  clinical_summary: z.string().nullable().optional(),
  created_at: z.string().min(1).optional(),
  deleted_at: z.string().nullable().optional(),
});

const manifestAppointmentSchema = z.object({
  id: z.number().int().positive(),
  patient_id: z.number().int().positive(),
  date_time: z.string().min(1),
  duration_minutes: z.number().int().positive(),
  status: z.enum(['scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled']),
  reason: z.string(),
  notes: z.string().nullable().optional(),
  reminder_dismissed: z.union([z.number().int().min(0).max(1), z.boolean()]).optional(),
  created_at: z.string().min(1).optional(),
  updated_at: z.string().nullable().optional(),
});

const manifestRecipeTemplateSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  file_type: z.enum(['pdf', 'docx']),
  original_name: z.string().min(1),
  relative_path: z.string().min(1),
  margins_json: z.string().min(2),
  is_active: z.union([z.number().int().min(0).max(1), z.boolean()]),
  created_at: z.string().min(1).optional(),
});

const manifestPatientRecipeSchema = z.object({
  id: z.number().int().positive(),
  patient_id: z.number().int().positive(),
  appointment_id: z.number().int().positive().nullable().optional(),
  template_id: z.number().int().positive().nullable().optional(),
  patient_name: z.string().min(1),
  recipe_text: z.string(),
  file_type: z.enum(['pdf', 'docx']),
  original_name: z.string().min(1),
  relative_path: z.string().min(1),
  created_at: z.string().min(1).optional(),
});

const manifestPatientFileSchema = z.object({
  id: z.number().int().positive(),
  patient_id: z.number().int().positive(),
  original_name: z.string().min(1),
  stored_name: z.string().min(1),
  relative_path: z.string().min(1),
  mime_type: z.string().min(1),
  extension: z.string().min(1),
  size_bytes: z.number().int().positive().max(MAX_FILE_SIZE_BYTES),
  file_date: z.string().min(1),
  created_at: z.string().min(1).optional(),
});

const manifestDoctorGuideSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().min(1),
  category: z.string().min(1),
  original_name: z.string().min(1),
  stored_name: z.string().min(1),
  relative_path: z.string().min(1),
  mime_type: z.string().min(1),
  extension: z.string().min(1),
  size_bytes: z.number().int().positive().max(MAX_FILE_SIZE_BYTES),
  file_date: z.string().min(1),
  created_at: z.string().min(1).optional(),
});

const backupManifestSchema = z
  .object({
    format_version: z.literal(BACKUP_FORMAT_VERSION).optional(),
    format: z.literal(BACKUP_FORMAT).optional(),
    version: z.literal(BACKUP_VERSION).optional(),
    exported_at: z.string().min(1),
    doctor: manifestDoctorSchema,
    patients: z.array(manifestPatientSchema),
    appointments: z.array(manifestAppointmentSchema),
    recipe_templates: z.array(manifestRecipeTemplateSchema),
    patient_recipes: z.array(manifestPatientRecipeSchema),
    patient_files: z.array(manifestPatientFileSchema),
    doctor_guides: z.array(manifestDoctorGuideSchema),
  })
  .refine(
    (data) =>
      data.format_version === BACKUP_FORMAT_VERSION ||
      (data.format === BACKUP_FORMAT && data.version === BACKUP_VERSION),
    { message: 'Formato o versión de respaldo incompatible.' }
  );

function validatePathSegments(rawPath: string): string[] {
  if (!rawPath || typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new BadRequestError('Ruta de entrada ZIP vacía o inválida.', 'INVALID_ZIP_ENTRY');
  }
  if (rawPath.includes('\0') || rawPath.includes('\\')) {
    throw new BadRequestError('Ruta de entrada ZIP contiene caracteres prohibidos.', 'ZIP_SLIP');
  }
  if (rawPath.startsWith('/') || /^[A-Za-z]:/.test(rawPath)) {
    throw new BadRequestError('Ruta absoluta no permitida dentro del respaldo ZIP.', 'ZIP_SLIP');
  }

  const segments = rawPath.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') {
      throw new BadRequestError('Ruta traversal no permitida dentro del respaldo ZIP.', 'ZIP_SLIP');
    }
  }
  return segments;
}

/**
 * Validates a ZIP entry path against Zip-Slip and enforces `manifest.json` or `files/*` layout.
 */
export function assertSafeZipEntryPath(entryPath: string): string {
  if (typeof entryPath !== 'string' || entryPath.endsWith('/')) {
    throw new BadRequestError('Entrada de archivo ZIP inválida.', 'INVALID_ZIP_ENTRY');
  }

  validatePathSegments(entryPath);

  if (entryPath === 'manifest.json') {
    return 'manifest.json';
  }

  if (!entryPath.startsWith('files/') || entryPath.length <= 'files/'.length) {
    throw new BadRequestError(
      'Las entradas adjuntas del respaldo deben residir bajo files/.',
      'ZIP_SLIP'
    );
  }

  return entryPath;
}

function assertSafeZipDirectoryPath(dirPath: string): void {
  const withoutTrailing = dirPath.endsWith('/') ? dirPath.slice(0, -1) : dirPath;
  validatePathSegments(withoutTrailing);
  if (withoutTrailing !== 'files' && !withoutTrailing.startsWith('files/')) {
    throw new BadRequestError(
      'Los directorios del respaldo deben residir bajo files/.',
      'ZIP_SLIP'
    );
  }
}

function resolveConfinedStoragePath(storageDir: string, relativePath: string): string {
  const segments = relativePath.split('/').filter(Boolean);
  if (segments.length === 0) {
    throw new BadRequestError('Ruta relativa de almacenamiento inválida.', 'INVALID_PATH');
  }
  return assertConfinedPath(storageDir, path.join(storageDir, ...segments));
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
  ).run(doctor.id, doctor.username, doctor.name, doctor.role_title, nowIso);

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

function isZipMagicHeader(header: Buffer): boolean {
  return (
    header.length >= 4 &&
    header[0] === 0x50 &&
    header[1] === 0x4b &&
    header[2] === 0x03 &&
    header[3] === 0x04
  );
}

function moveOrCopyFile(sourcePath: string, targetPath: string): void {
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

async function extractEntryToStaging(
  entry: JSZip.JSZipObject,
  stagingFilePath: string,
  remainingBytes: number
): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    let written = 0;
    let settled = false;
    const readStream = entry.nodeStream('nodebuffer');
    const writeStream = fs.createWriteStream(stagingFilePath);

    const fail = (err: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      readStream.unpipe(writeStream);
      if ('destroy' in readStream && typeof readStream.destroy === 'function') {
        readStream.destroy();
      }
      writeStream.destroy();
      reject(err);
    };

    readStream.on('data', (chunk: Buffer) => {
      written += chunk.length;
      if (written > remainingBytes) {
        fail(
          new PayloadTooLargeError(
            'El contenido descomprimido del respaldo excede el máximo de 1 GB.',
            'BACKUP_TOO_LARGE'
          )
        );
      }
    });

    readStream.on('error', () => {
      fail(new BadRequestError('Archivo .zip corrupto o dañado.', 'CORRUPT_ZIP'));
    });
    writeStream.on('error', fail);
    writeStream.on('finish', () => {
      if (!settled) {
        settled = true;
        resolve(written);
      }
    });

    readStream.pipe(writeStream);
  });
}

function resolveUniqueUsername(db: DatabaseSync, rawBase: string): string {
  const cleanBase = rawBase.trim() || 'doctor';
  const existsStmt = db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)');
  if (!existsStmt.get(cleanBase)) {
    return cleanBase;
  }

  let suffix = 2;
  while (existsStmt.get(`${cleanBase}_${suffix}`)) {
    suffix += 1;
  }
  return `${cleanBase}_${suffix}`;
}

/**
 * Streams a portable `.zip` backup for the authenticated doctor without exposing other doctors or secrets.
 */
export async function exportDoctorBackupZip(
  db: DatabaseSync,
  storageDir: string,
  doctorId: number,
  res: Response
): Promise<void> {
  const doctorRow = db
    .prepare(
      `SELECT id, email, username, password_hash, role, name, first_name, last_name, role_title, created_at
       FROM users
       WHERE id = ? AND role = 'doctor'`
    )
    .get(doctorId) as unknown as UserRow | undefined;

  if (!doctorRow) {
    throw new NotFoundError('Doctor no encontrado.');
  }

  const patients = db
    .prepare(
      `SELECT id, full_name, email, phone, date_of_birth, gender, blood_type, allergies,
              emergency_contact, emergency_phone, clinical_summary, created_at, deleted_at
       FROM patients
       WHERE assigned_doctor_id = ?
       ORDER BY id ASC`
    )
    .all(doctorId) as unknown as PatientRow[];

  const appointments = db
    .prepare(
      `SELECT id, patient_id, date_time, duration_minutes, status, reason, notes,
              reminder_dismissed, created_at, updated_at
       FROM appointments
       WHERE doctor_id = ?
       ORDER BY id ASC`
    )
    .all(doctorId) as unknown as AppointmentRow[];

  const recipeTemplates = db
    .prepare(
      `SELECT id, name, file_type, original_name, relative_path, margins_json, is_active, created_at
       FROM recipe_templates
       WHERE doctor_id = ?
       ORDER BY id ASC`
    )
    .all(doctorId) as unknown as RecipeTemplateRow[];

  const patientRecipes = db
    .prepare(
      `SELECT id, patient_id, appointment_id, template_id, patient_name, recipe_text,
              file_type, original_name, relative_path, created_at
       FROM patient_recipes
       WHERE doctor_id = ?
       ORDER BY id ASC`
    )
    .all(doctorId) as unknown as PatientRecipeRow[];

  const patientFiles = db
    .prepare(
      `SELECT id, patient_id, original_name, stored_name, relative_path,
              mime_type, extension, size_bytes, file_date, created_at
       FROM patient_files
       WHERE doctor_id = ?
       ORDER BY id ASC`
    )
    .all(doctorId) as unknown as PatientFileRow[];

  const doctorGuides = db
    .prepare(
      `SELECT id, title, category, original_name, stored_name, relative_path,
              mime_type, extension, size_bytes, file_date, created_at
       FROM doctor_guides
       WHERE doctor_id = ?
       ORDER BY id ASC`
    )
    .all(doctorId) as unknown as DoctorGuideRow[];

  const manifest = {
    format_version: BACKUP_FORMAT_VERSION,
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exported_at: new Date().toISOString(),
    doctor: doctorRow,
    patients,
    appointments,
    recipe_templates: recipeTemplates,
    patient_recipes: patientRecipes,
    patient_files: patientFiles,
    doctor_guides: doctorGuides,
  };

  const relativePaths = [
    ...recipeTemplates.map((t) => t.relative_path),
    ...patientRecipes.map((r) => r.relative_path),
    ...patientFiles.map((f) => f.relative_path),
    ...doctorGuides.map((g) => g.relative_path),
  ];

  const zipfile = new yazl.ZipFile();
  zipfile.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'), 'manifest.json');

  const addedEntries = new Set<string>();
  for (const relPath of relativePaths) {
    const normalizedRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const zipEntryPath = assertSafeZipEntryPath(`files/${normalizedRel}`);
    if (addedEntries.has(zipEntryPath)) {
      continue;
    }

    const diskPath = resolveConfinedStoragePath(storageDir, normalizedRel);
    if (fs.existsSync(diskPath) && fs.statSync(diskPath).isFile()) {
      addedEntries.add(zipEntryPath);
      zipfile.addFile(diskPath, zipEntryPath);
    }
  }

  const rawUsername = doctorRow.username?.trim() || doctorRow.email.split('@')[0] || 'doctor';
  const safeUsername = sanitizeFileName(rawUsername).replace(/\.[^.]+$/, '') || 'doctor';
  const dateStamp = new Date().toISOString().slice(0, 10);
  const downloadFilename = `localdoctors-backup-${safeUsername}-${dateStamp}.zip`;

  res.status(200);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${downloadFilename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');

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
 * Validates and transactionally restores a portable `.zip` backup for a doctor without affecting other doctors.
 */
export async function restoreDoctorBackupZip(
  db: DatabaseSync,
  storageDir: string,
  zipFilePath: string,
  password: string
): Promise<RestoreBackupResponseDTO> {
  if (!password || typeof password !== 'string') {
    throw new BadRequestError('Debe ingresar la contraseña de la copia de seguridad.', 'MISSING_PASSWORD');
  }

  if (password.length > 128) {
    throw new BadRequestError('La contraseña excede la longitud máxima permitida.', 'PASSWORD_TOO_LONG');
  }

  if (!zipFilePath || !fs.existsSync(zipFilePath)) {
    throw new BadRequestError('Archivo de respaldo no encontrado.', 'MISSING_FILE');
  }

  const fileStat = fs.statSync(zipFilePath);
  if (!fileStat.isFile() || fileStat.size <= 0) {
    throw new BadRequestError('El archivo de respaldo está vacío.', 'EMPTY_FILE');
  }

  const { backupMaxZipBytes } = getConfig();
  if (fileStat.size > backupMaxZipBytes) {
    throw new PayloadTooLargeError(
      'El archivo de respaldo excede el tamaño máximo permitido.',
      'FILE_TOO_LARGE'
    );
  }

  const headerBytes = readFileHeaderBytes(zipFilePath, 16);
  if (!isZipMagicHeader(headerBytes)) {
    throw new BadRequestError(
      'El archivo adjunto no es un respaldo .zip válido.',
      'INVALID_ZIP_FILE'
    );
  }

  let zip: JSZip;
  try {
    const zipBuffer = await fs.promises.readFile(zipFilePath);
    zip = await JSZip.loadAsync(zipBuffer);
  } catch {
    throw new BadRequestError(
      'El archivo .zip está corrupto o no se puede descomprimir.',
      'CORRUPT_ZIP'
    );
  }

  for (const entry of Object.values(zip.files)) {
    if (entry.dir) {
      assertSafeZipDirectoryPath(entry.name);
    } else {
      assertSafeZipEntryPath(entry.name);
    }
  }

  const manifestEntry = zip.file('manifest.json');
  if (!manifestEntry || manifestEntry.dir) {
    throw new BadRequestError(
      'La copia de seguridad no contiene manifest.json.',
      'MISSING_MANIFEST'
    );
  }

  const stagingDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ld-backup-restore-'));
  try {
    const manifestStagingPath = path.join(stagingDir, 'manifest.json');
    const manifestSize = await extractEntryToStaging(
      manifestEntry,
      manifestStagingPath,
      MAX_MANIFEST_BYTES
    );

    let parsedJson: unknown;
    try {
      const manifestRaw = await fs.promises.readFile(manifestStagingPath, 'utf8');
      parsedJson = JSON.parse(manifestRaw);
    } catch {
      throw new BadRequestError(
        'El archivo manifest.json no contiene JSON válido.',
        'INVALID_MANIFEST'
      );
    }

    const parsedManifest = backupManifestSchema.safeParse(parsedJson);
    if (!parsedManifest.success) {
      throw new BadRequestError(
        parsedManifest.error.issues[0]?.message || 'El manifest.json del respaldo es inválido.',
        'INVALID_MANIFEST'
      );
    }

    const manifest = parsedManifest.data;

    const passwordMatchesManifest = await bcrypt.compare(
      password,
      manifest.doctor.password_hash
    );
    if (!passwordMatchesManifest) {
      throw new UnauthorizedError('Contraseña incorrecta para esta copia de seguridad.');
    }

    const normalizedEmail = manifest.doctor.email.trim().toLowerCase();
    const existingLocalUser = db
      .prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)')
      .get(normalizedEmail) as unknown as UserRow | undefined;

    if (existingLocalUser) {
      if (existingLocalUser.role !== 'doctor') {
        throw new ConflictError(
          'El correo del respaldo pertenece a una cuenta local que no es de doctor.'
        );
      }

      const passwordMatchesLocal = await bcrypt.compare(
        password,
        existingLocalUser.password_hash
      );
      if (!passwordMatchesLocal) {
        throw new UnauthorizedError(
          'La contraseña no coincide con la cuenta local existente.'
        );
      }
    }

    let totalUncompressed = manifestSize;
    const stagedFilesByZipPath = new Map<string, { path: string; size: number }>();

    const referencedZipPaths = [
      ...manifest.recipe_templates.map((item) => item.relative_path),
      ...manifest.patient_recipes.map((item) => item.relative_path),
      ...manifest.patient_files.map((item) => item.relative_path),
      ...manifest.doctor_guides.map((item) => item.relative_path),
    ];

    for (const relPath of referencedZipPaths) {
      const normalizedRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
      const zipEntryPath = assertSafeZipEntryPath(`files/${normalizedRel}`);
      if (stagedFilesByZipPath.has(zipEntryPath)) {
        continue;
      }

      const zipEntry = zip.file(zipEntryPath);
      if (!zipEntry || zipEntry.dir) {
        continue;
      }

      const stagedFilePath = path.join(stagingDir, `${crypto.randomUUID()}.bin`);
      const entrySize = await extractEntryToStaging(
        zipEntry,
        stagedFilePath,
        MAX_UNCOMPRESSED_BACKUP_BYTES - totalUncompressed
      );
      totalUncompressed += entrySize;
      stagedFilesByZipPath.set(zipEntryPath, { path: stagedFilePath, size: entrySize });
    }

    const writtenPaths: string[] = [];
    const patientIdMap = new Map<number, number>();
    const appointmentIdMap = new Map<number, number>();
    const templateIdMap = new Map<number, number>();

    let targetDoctorId: number;
    const summary: RestoreBackupSummary = {
      patients_restored: 0,
      appointments_restored: 0,
      recipe_templates_restored: 0,
      patient_recipes_restored: 0,
      patient_files_restored: 0,
      doctor_guides_restored: 0,
    };

    const placeStagedFile = (
      zipEntryPath: string,
      targetDir: string,
      preferredFileName: string,
      claimedMime?: string,
      allowedExtensions?: ReadonlySet<string>
    ): {
      storedName: string;
      relativePath: string;
      sizeBytes: number;
      mimeType: string;
      extension: string;
    } | null => {
      const staged = stagedFilesByZipPath.get(zipEntryPath);
      if (!staged) {
        return null;
      }

      const validated = validateUploadedFileOnDisk(
        staged.path,
        preferredFileName,
        staged.size,
        claimedMime
      );
      if (allowedExtensions && !allowedExtensions.has(validated.extension)) {
        throw new BadRequestError(
          'Solo se permiten plantillas .pdf o .docx en la copia de seguridad.',
          'INVALID_TEMPLATE_EXTENSION'
        );
      }

      fs.mkdirSync(targetDir, { recursive: true });
      const { storedName, fullPath } = resolveUniqueFilePath(targetDir, validated.safeOriginalName);
      writtenPaths.push(fullPath);
      moveOrCopyFile(staged.path, fullPath);
      const relativePath = path.relative(path.resolve(storageDir), fullPath).split(path.sep).join('/');
      return {
        storedName,
        relativePath,
        sizeBytes: staged.size,
        mimeType: validated.mimeType,
        extension: validated.extension,
      };
    };

    db.exec('BEGIN IMMEDIATE;');
    try {
      if (existingLocalUser) {
        targetDoctorId = Number(existingLocalUser.id);
      } else {
        const desiredUsername =
          manifest.doctor.username?.trim() ||
          normalizedEmail.split('@')[0] ||
          'doctor';
        const resolvedUsername = resolveUniqueUsername(db, desiredUsername);
        const createdAt = manifest.doctor.created_at || new Date().toISOString();

        const insertUserRes = db
          .prepare(
            `INSERT INTO users (
               email, username, password_hash, role, name, first_name, last_name, role_title, created_at
             ) VALUES (?, ?, ?, 'doctor', ?, ?, ?, ?, ?)`
          )
          .run(
            normalizedEmail,
            resolvedUsername,
            manifest.doctor.password_hash,
            manifest.doctor.name,
            manifest.doctor.first_name ?? null,
            manifest.doctor.last_name ?? null,
            manifest.doctor.role_title ?? null,
            createdAt
          );
        targetDoctorId = Number(insertUserRes.lastInsertRowid);
      }

      const insertPatientStmt = db.prepare(
        `INSERT INTO patients (
           full_name, email, phone, date_of_birth, gender, blood_type, allergies,
           emergency_contact, emergency_phone, clinical_summary, assigned_doctor_id,
           created_at, deleted_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const patient of manifest.patients) {
        const resPatient = insertPatientStmt.run(
          patient.full_name,
          patient.email ?? null,
          patient.phone ?? null,
          patient.date_of_birth ?? null,
          patient.gender ?? null,
          patient.blood_type ?? null,
          patient.allergies ?? null,
          patient.emergency_contact ?? null,
          patient.emergency_phone ?? null,
          patient.clinical_summary ?? null,
          targetDoctorId,
          patient.created_at || new Date().toISOString(),
          patient.deleted_at ?? null
        );
        patientIdMap.set(patient.id, Number(resPatient.lastInsertRowid));
        summary.patients_restored += 1;
      }

      const insertAppointmentStmt = db.prepare(
        `INSERT INTO appointments (
           patient_id, doctor_id, date_time, duration_minutes, status, reason,
           notes, reminder_dismissed, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const appt of manifest.appointments) {
        const mappedPatientId = patientIdMap.get(appt.patient_id);
        if (!mappedPatientId) {
          throw new BadRequestError(
            'Una cita en el respaldo referencia un paciente inexistente.',
            'INVALID_MANIFEST_REFERENCE'
          );
        }

        const dismissed =
          typeof appt.reminder_dismissed === 'boolean'
            ? appt.reminder_dismissed
              ? 1
              : 0
            : (appt.reminder_dismissed ?? 0);

        const resAppt = insertAppointmentStmt.run(
          mappedPatientId,
          targetDoctorId,
          appt.date_time,
          appt.duration_minutes,
          appt.status,
          appt.reason,
          appt.notes ?? null,
          dismissed,
          appt.created_at || new Date().toISOString(),
          appt.updated_at ?? null
        );
        appointmentIdMap.set(appt.id, Number(resAppt.lastInsertRowid));
        summary.appointments_restored += 1;
      }

      const insertTemplateStmt = db.prepare(
        `INSERT INTO recipe_templates (
           doctor_id, name, file_type, original_name, relative_path, margins_json, is_active, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const tpl of manifest.recipe_templates) {
        const normalizedRel = tpl.relative_path.replace(/\\/g, '/').replace(/^\/+/, '');
        const zipEntryPath = assertSafeZipEntryPath(`files/${normalizedRel}`);
        const targetDir = assertConfinedPath(
          storageDir,
          path.join(storageDir, `doctor_${targetDoctorId}`, 'recipe_templates')
        );
        const preferredName = path.posix.basename(normalizedRel) || tpl.original_name;
        const placed = placeStagedFile(
          zipEntryPath,
          targetDir,
          preferredName,
          undefined,
          new Set(['.pdf', '.docx'])
        );
        const finalRelPath =
          placed?.relativePath ??
          path.posix.join(`doctor_${targetDoctorId}`, 'recipe_templates', sanitizeFileName(preferredName));
        const finalFileType = placed
          ? placed.extension === '.docx'
            ? 'docx'
            : 'pdf'
          : tpl.file_type;

        const isActive =
          typeof tpl.is_active === 'boolean' ? (tpl.is_active ? 1 : 0) : tpl.is_active;

        const resTpl = insertTemplateStmt.run(
          targetDoctorId,
          tpl.name,
          finalFileType,
          tpl.original_name,
          finalRelPath,
          tpl.margins_json,
          isActive,
          tpl.created_at || new Date().toISOString()
        );
        templateIdMap.set(tpl.id, Number(resTpl.lastInsertRowid));
        summary.recipe_templates_restored += 1;
      }

      const insertRecipeStmt = db.prepare(
        `INSERT INTO patient_recipes (
           doctor_id, patient_id, appointment_id, template_id, patient_name, recipe_text,
           file_type, original_name, relative_path, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const recipe of manifest.patient_recipes) {
        const mappedPatientId = patientIdMap.get(recipe.patient_id);
        if (!mappedPatientId) {
          throw new BadRequestError(
            'Un récipe en el respaldo referencia un paciente inexistente.',
            'INVALID_MANIFEST_REFERENCE'
          );
        }

        const mappedAppointmentId =
          recipe.appointment_id !== null && recipe.appointment_id !== undefined
            ? (appointmentIdMap.get(recipe.appointment_id) ?? null)
            : null;
        const mappedTemplateId =
          recipe.template_id !== null && recipe.template_id !== undefined
            ? (templateIdMap.get(recipe.template_id) ?? null)
            : null;

        const normalizedRel = recipe.relative_path.replace(/\\/g, '/').replace(/^\/+/, '');
        const zipEntryPath = assertSafeZipEntryPath(`files/${normalizedRel}`);
        const targetDir = assertConfinedPath(
          storageDir,
          path.join(storageDir, `doctor_${targetDoctorId}`, `patient_${mappedPatientId}`, 'recipes')
        );
        const preferredName = path.posix.basename(normalizedRel) || recipe.original_name;
        const placed = placeStagedFile(zipEntryPath, targetDir, preferredName);
        const finalRelPath =
          placed?.relativePath ??
          path.posix.join(
            `doctor_${targetDoctorId}`,
            `patient_${mappedPatientId}`,
            'recipes',
            sanitizeFileName(preferredName)
          );

        insertRecipeStmt.run(
          targetDoctorId,
          mappedPatientId,
          mappedAppointmentId,
          mappedTemplateId,
          recipe.patient_name,
          recipe.recipe_text,
          recipe.file_type,
          recipe.original_name,
          finalRelPath,
          recipe.created_at || new Date().toISOString()
        );
        summary.patient_recipes_restored += 1;
      }

      const insertPatientFileStmt = db.prepare(
        `INSERT INTO patient_files (
           patient_id, doctor_id, original_name, stored_name, relative_path,
           mime_type, extension, size_bytes, file_date, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const pf of manifest.patient_files) {
        const mappedPatientId = patientIdMap.get(pf.patient_id);
        if (!mappedPatientId) {
          throw new BadRequestError(
            'Un archivo de expediente en el respaldo referencia un paciente inexistente.',
            'INVALID_MANIFEST_REFERENCE'
          );
        }

        const normalizedRel = pf.relative_path.replace(/\\/g, '/').replace(/^\/+/, '');
        const zipEntryPath = assertSafeZipEntryPath(`files/${normalizedRel}`);
        const targetDir = assertConfinedPath(
          storageDir,
          path.join(storageDir, 'doctors', String(targetDoctorId), 'patients', String(mappedPatientId))
        );
        const preferredName = pf.stored_name || pf.original_name;
        const placed = placeStagedFile(zipEntryPath, targetDir, preferredName, pf.mime_type);
        const finalStoredName = placed?.storedName ?? sanitizeFileName(preferredName);
        const finalRelPath =
          placed?.relativePath ??
          path.posix.join('doctors', String(targetDoctorId), 'patients', String(mappedPatientId), finalStoredName);
        const finalSizeBytes = placed ? placed.sizeBytes : pf.size_bytes;
        const finalMimeType = placed?.mimeType ?? pf.mime_type;
        const finalExtension = placed?.extension ?? pf.extension;

        if (finalSizeBytes <= 0 || finalSizeBytes > MAX_FILE_SIZE_BYTES) {
          throw new BadRequestError(
            'El archivo adjunto tiene un tamaño inválido.',
            'INVALID_FILE_SIZE'
          );
        }

        insertPatientFileStmt.run(
          mappedPatientId,
          targetDoctorId,
          pf.original_name,
          finalStoredName,
          finalRelPath,
          finalMimeType,
          finalExtension,
          finalSizeBytes,
          pf.file_date,
          pf.created_at || new Date().toISOString()
        );
        summary.patient_files_restored += 1;
      }

      const insertGuideStmt = db.prepare(
        `INSERT INTO doctor_guides (
           doctor_id, title, category, original_name, stored_name, relative_path,
           mime_type, extension, size_bytes, file_date, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const guide of manifest.doctor_guides) {
        const normalizedRel = guide.relative_path.replace(/\\/g, '/').replace(/^\/+/, '');
        const zipEntryPath = assertSafeZipEntryPath(`files/${normalizedRel}`);
        const targetDir = assertConfinedPath(
          storageDir,
          path.join(storageDir, 'doctors', String(targetDoctorId), 'guides')
        );
        const preferredName = guide.stored_name || guide.original_name;
        const placed = placeStagedFile(zipEntryPath, targetDir, preferredName, guide.mime_type);
        const finalStoredName = placed?.storedName ?? sanitizeFileName(preferredName);
        const finalRelPath =
          placed?.relativePath ??
          path.posix.join('doctors', String(targetDoctorId), 'guides', finalStoredName);
        const finalSizeBytes = placed ? placed.sizeBytes : guide.size_bytes;
        const finalMimeType = placed?.mimeType ?? guide.mime_type;
        const finalExtension = placed?.extension ?? guide.extension;

        if (finalSizeBytes <= 0 || finalSizeBytes > MAX_FILE_SIZE_BYTES) {
          throw new BadRequestError(
            'La guía clínica adjunta tiene un tamaño inválido.',
            'INVALID_FILE_SIZE'
          );
        }

        insertGuideStmt.run(
          targetDoctorId,
          guide.title,
          guide.category,
          guide.original_name,
          finalStoredName,
          finalRelPath,
          finalMimeType,
          finalExtension,
          finalSizeBytes,
          guide.file_date,
          guide.created_at || new Date().toISOString()
        );
        summary.doctor_guides_restored += 1;
      }

      const doctorRow = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(targetDoctorId) as unknown as UserRow | undefined;

      if (!doctorRow) {
        throw new Error('No se pudo cargar el doctor restaurado.');
      }

      const doctor = toDoctorPublicDTO(doctorRow);
      recordRecentSession(db, doctor);

      db.exec('COMMIT;');

      const token = generateDoctorToken(doctor);
      return { token, doctor, summary };
    } catch (error) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // Ignore rollback failure when transaction is already aborted.
      }
      for (const writtenPath of writtenPaths) {
        if (fs.existsSync(writtenPath)) {
          fs.rmSync(writtenPath, { force: true });
        }
      }
      throw error;
    }
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}
