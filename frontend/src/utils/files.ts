export const MAX_UPLOAD_BYTES = 26_214_400; // 25 MB exactos según API_CONTRACT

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

export function validateClientUploadFile(file: File): string | null {
  if (file.size <= 0) {
    return 'El archivo está vacío (0 bytes). Selecciona un archivo válido.';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return 'El archivo excede el tamaño máximo permitido de 25 MB.';
  }
  const dotIndex = file.name.lastIndexOf('.');
  const ext = dotIndex >= 0 ? file.name.slice(dotIndex).toLowerCase() : '';
  if (!ALLOWED_UPLOAD_EXTENSIONS.includes(ext as (typeof ALLOWED_UPLOAD_EXTENSIONS)[number])) {
    return `Extensión no permitida (${ext || 'sin extensión'}). Formatos válidos: PDF, Office, texto/CSV e imágenes.`;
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
