export const MAX_UPLOAD_BYTES = 209_715_200; // 200 MB exactos según API_CONTRACT
export const MAX_RECIPE_TEMPLATE_BYTES = 26_214_400; // 25 MB exactos para plantillas de récipes
export const MAX_BACKUP_ZIP_BYTES = 524_288_000; // 500 MB exactos para copias de seguridad .zip

export const ALLOWED_UPLOAD_EXTENSIONS = [
  '.pdf',
  '.doc',
  '.xls',
  '.ppt',
  '.docx',
  '.xlsx',
  '.pptx',
  '.odt',
  '.ods',
  '.txt',
  '.csv',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
] as const;

export const ALLOWED_ACCEPT_ATTR = ALLOWED_UPLOAD_EXTENSIONS.join(',');

function getLowerExtension(filename: string): string {
  const dotIndex = filename.lastIndexOf('.');
  return dotIndex >= 0 ? filename.slice(dotIndex).toLowerCase() : '';
}

export function validateClientUploadFile(file: File): string | null {
  if (file.size <= 0) {
    return 'El archivo está vacío (0 bytes). Selecciona un archivo válido.';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return 'El archivo excede el tamaño máximo permitido de 200 MB.';
  }
  const ext = getLowerExtension(file.name);
  if (!ALLOWED_UPLOAD_EXTENSIONS.includes(ext as (typeof ALLOWED_UPLOAD_EXTENSIONS)[number])) {
    return `Extensión no permitida (${ext || 'sin extensión'}). Formatos válidos: PDF, Office, texto/CSV e imágenes.`;
  }
  return null;
}

export function validateRecipeTemplateFile(file: File): string | null {
  if (file.size <= 0) {
    return 'La plantilla está vacía (0 bytes). Selecciona un archivo .pdf o .docx válido.';
  }
  if (file.size > MAX_RECIPE_TEMPLATE_BYTES) {
    return 'La plantilla excede el tamaño máximo permitido de 25 MB.';
  }
  const ext = getLowerExtension(file.name);
  if (ext !== '.pdf' && ext !== '.docx') {
    return `Formato de plantilla no permitido (${ext || 'sin extensión'}). Usa únicamente .pdf o .docx.`;
  }
  return null;
}

export function validateBackupZipFile(file: File): string | null {
  if (file.size <= 0) {
    return 'El archivo de respaldo está vacío (0 bytes).';
  }
  if (file.size > MAX_BACKUP_ZIP_BYTES) {
    return 'El archivo de respaldo excede el tamaño máximo permitido de 500 MB.';
  }
  const ext = getLowerExtension(file.name);
  if (ext !== '.zip') {
    return 'La copia de seguridad debe ser un archivo .zip exportado desde LocalDoctors.';
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function isImageExtension(extension: string): boolean {
  const normalized = extension.toLowerCase();
  return ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'].includes(normalized);
}
