import fs from 'node:fs';
import path from 'node:path';

export const MAX_FILE_SIZE_BYTES = 200 * 1024 * 1024; // 200 MB

export class BadRequestError extends Error {
  public readonly statusCode = 400;
  public readonly code: string;

  constructor(message: string, code = 'BAD_REQUEST') {
    super(message);
    this.name = 'BadRequestError';
    this.code = code;
  }
}

export class PayloadTooLargeError extends Error {
  public readonly statusCode = 413;
  public readonly code: string;

  constructor(message: string, code = 'PAYLOAD_TOO_LARGE') {
    super(message);
    this.name = 'PayloadTooLargeError';
    this.code = code;
  }
}

export interface ValidatedFileMeta {
  extension: string;
  mimeType: string;
  safeOriginalName: string;
}

interface AllowedFormatSpec {
  mimeType: string;
  matchesMagic: (buffer: Buffer) => boolean;
}

function hasPrefix(buffer: Buffer, bytes: number[]): boolean {
  if (buffer.length < bytes.length) {
    return false;
  }
  for (let i = 0; i < bytes.length; i += 1) {
    if (buffer[i] !== bytes[i]) {
      return false;
    }
  }
  return true;
}

function isPdf(buffer: Buffer): boolean {
  return hasPrefix(buffer, [0x25, 0x50, 0x44, 0x46]); // %PDF
}

function isPng(buffer: Buffer): boolean {
  return hasPrefix(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
}

function isJpeg(buffer: Buffer): boolean {
  return hasPrefix(buffer, [0xff, 0xd8, 0xff]);
}

function isGif(buffer: Buffer): boolean {
  if (buffer.length < 6) {
    return false;
  }
  const header = buffer.subarray(0, 6).toString('ascii');
  return header === 'GIF87a' || header === 'GIF89a';
}

function isWebp(buffer: Buffer): boolean {
  if (buffer.length < 12) {
    return false;
  }
  return (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

function isBmp(buffer: Buffer): boolean {
  return hasPrefix(buffer, [0x42, 0x4d]); // BM
}

function isOle2(buffer: Buffer): boolean {
  return hasPrefix(buffer, [0xd0, 0xcf, 0x11, 0xe0]);
}

function isZipContainer(buffer: Buffer): boolean {
  return hasPrefix(buffer, [0x50, 0x4b, 0x03, 0x04]);
}

function isPlainText(buffer: Buffer): boolean {
  return buffer.length > 0 && !buffer.includes(0x00);
}

const ALLOWED_FORMATS: Record<string, AllowedFormatSpec> = {
  '.pdf': { mimeType: 'application/pdf', matchesMagic: isPdf },
  '.png': { mimeType: 'image/png', matchesMagic: isPng },
  '.jpg': { mimeType: 'image/jpeg', matchesMagic: isJpeg },
  '.jpeg': { mimeType: 'image/jpeg', matchesMagic: isJpeg },
  '.gif': { mimeType: 'image/gif', matchesMagic: isGif },
  '.webp': { mimeType: 'image/webp', matchesMagic: isWebp },
  '.bmp': { mimeType: 'image/bmp', matchesMagic: isBmp },
  '.doc': { mimeType: 'application/msword', matchesMagic: isOle2 },
  '.xls': { mimeType: 'application/vnd.ms-excel', matchesMagic: isOle2 },
  '.ppt': { mimeType: 'application/vnd.ms-powerpoint', matchesMagic: isOle2 },
  '.docx': {
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    matchesMagic: isZipContainer,
  },
  '.xlsx': {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    matchesMagic: isZipContainer,
  },
  '.pptx': {
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    matchesMagic: isZipContainer,
  },
  '.odt': {
    mimeType: 'application/vnd.oasis.opendocument.text',
    matchesMagic: isZipContainer,
  },
  '.ods': {
    mimeType: 'application/vnd.oasis.opendocument.spreadsheet',
    matchesMagic: isZipContainer,
  },
  '.txt': { mimeType: 'text/plain', matchesMagic: isPlainText },
  '.csv': { mimeType: 'text/csv', matchesMagic: isPlainText },
};

const BLOCKED_MIMES = new Set([
  'application/x-msdownload',
  'application/x-dosexec',
  'application/x-executable',
  'application/javascript',
  'text/javascript',
  'text/html',
  'image/svg+xml',
  'application/x-sh',
]);

/**
 * Normalizes a client-provided file name, removing traversal segments and unsafe characters.
 */
export function sanitizeFileName(name: string): string {
  const normalizedSlashes = name.replace(/\\/g, '/');
  const baseName = path.posix.basename(normalizedSlashes).replace(/\0/g, '').trim();

  const lastDot = baseName.lastIndexOf('.');
  const rawStem = lastDot > 0 ? baseName.slice(0, lastDot) : baseName;
  const rawExt = lastDot > 0 ? baseName.slice(lastDot) : '';

  const cleanExt = rawExt
    .toLowerCase()
    .replace(/[^a-z0-9.]/g, '')
    .slice(0, 16);

  const cleanStem = rawStem
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/\.+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '')
    .slice(0, 120);

  const safeStem = cleanStem || 'archivo';
  return `${safeStem}${cleanExt}`;
}

/**
 * Ensures `candidatePath` resolves strictly inside `rootDir` to prevent path traversal.
 */
export function assertConfinedPath(rootDir: string, candidatePath: string): string {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedCandidate = path.resolve(candidatePath);
  const relative = path.relative(resolvedRoot, resolvedCandidate);

  if (
    !relative ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new BadRequestError('Ruta de archivo fuera del directorio permitido.', 'INVALID_PATH');
  }

  return resolvedCandidate;
}

function formatDateStamp(now: Date): string {
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  return `${year}${month}${day}_${hours}${minutes}${seconds}`;
}

/**
 * Resolves a non-overwriting file path in `targetDir`, adding a timestamped suffix on collision.
 */
export function resolveUniqueFilePath(
  targetDir: string,
  sanitizedName: string,
  now: Date = new Date()
): { storedName: string; fullPath: string } {
  const safeName = sanitizeFileName(sanitizedName);
  const firstCandidate = assertConfinedPath(targetDir, path.join(targetDir, safeName));
  if (!fs.existsSync(firstCandidate)) {
    return { storedName: safeName, fullPath: firstCandidate };
  }

  const parsed = path.parse(safeName);
  const stamp = formatDateStamp(now);
  let counter = 1;

  while (true) {
    const candidateName = `${parsed.name}_${stamp}_${counter}${parsed.ext}`;
    const candidatePath = assertConfinedPath(targetDir, path.join(targetDir, candidateName));
    if (!fs.existsSync(candidatePath)) {
      return { storedName: candidateName, fullPath: candidatePath };
    }
    counter += 1;
  }
}

function validateFileSize(sizeBytes: number): void {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    throw new BadRequestError('El archivo no puede estar vacío.', 'EMPTY_FILE');
  }

  if (sizeBytes > MAX_FILE_SIZE_BYTES) {
    throw new PayloadTooLargeError(
      'El archivo excede el tamaño máximo permitido de 200 MB.',
      'FILE_TOO_LARGE'
    );
  }
}

function validateFileHeaderAndMetadata(
  originalName: string,
  headerBuffer: Buffer,
  claimedMime?: string
): ValidatedFileMeta {
  if (!headerBuffer || headerBuffer.length === 0) {
    throw new BadRequestError('El archivo no puede estar vacío.', 'EMPTY_FILE');
  }

  const normalizedMime = claimedMime?.split(';')[0].trim().toLowerCase();
  if (normalizedMime && BLOCKED_MIMES.has(normalizedMime)) {
    throw new BadRequestError('Tipo MIME de archivo no permitido.', 'INVALID_FILE_TYPE');
  }

  const safeOriginalName = sanitizeFileName(originalName || 'archivo');
  const extension = path.extname(safeOriginalName).toLowerCase();
  const formatSpec = ALLOWED_FORMATS[extension];

  if (!formatSpec) {
    throw new BadRequestError(
      `Extensión de archivo no permitida: ${extension || '(sin extensión)'}.`,
      'INVALID_FILE_EXTENSION'
    );
  }

  if (!formatSpec.matchesMagic(headerBuffer)) {
    throw new BadRequestError(
      'El contenido del archivo no coincide con la extensión declarada.',
      'INVALID_FILE_SIGNATURE'
    );
  }

  return {
    extension,
    mimeType: formatSpec.mimeType,
    safeOriginalName,
  };
}

/**
 * Reads up to `byteCount` header bytes from a file on disk without loading the full file in RAM.
 */
export function readFileHeaderBytes(filePath: string, byteCount = 16): Buffer {
  const safeCount = Math.max(1, Math.min(byteCount, 4096));
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(safeCount);
    const bytesRead = fs.readSync(fd, buffer, 0, safeCount, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Validates size, extension whitelist, and magic bytes using only the first 16 bytes on disk.
 */
export function validateUploadedFileOnDisk(
  filePath: string,
  originalName: string,
  sizeBytes: number,
  claimedMime?: string
): ValidatedFileMeta {
  validateFileSize(sizeBytes);
  const headerBuffer = readFileHeaderBytes(filePath, 16);
  return validateFileHeaderAndMetadata(originalName, headerBuffer, claimedMime);
}

/**
 * Validates size, extension whitelist, and magic bytes for an uploaded file buffer.
 */
export function validateUploadedFile(
  originalName: string,
  buffer: Buffer,
  claimedMime?: string
): ValidatedFileMeta {
  validateFileSize(buffer ? buffer.length : 0);
  return validateFileHeaderAndMetadata(originalName, buffer, claimedMime);
}
