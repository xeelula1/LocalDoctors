import type { ApiErrorPayload } from '../types/api';

const TOKEN_STORAGE_KEY = 'localdoctors_auth_token';

let inMemoryToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: Record<string, string[] | undefined>;

  constructor(
    status: number,
    message: string,
    code?: string,
    details?: Record<string, string[] | undefined>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getAuthToken(): string | null {
  if (inMemoryToken) {
    return inMemoryToken;
  }
  try {
    const stored = sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (stored) {
      inMemoryToken = stored;
      return stored;
    }
  } catch {
    // Ignorar errores de almacenamiento en contextos restringidos
  }
  return null;
}

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignorar errores de almacenamiento
  }
}

export function registerUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  signal?: AbortSignal;
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  let payload: Partial<ApiErrorPayload> | null = null;
  try {
    payload = (await response.json()) as Partial<ApiErrorPayload>;
  } catch {
    payload = null;
  }

  const message =
    payload && typeof payload.error === 'string' && payload.error.trim().length > 0
      ? payload.error
      : `Error de comunicación con el servidor (${response.status}).`;

  return new ApiError(response.status, message, payload?.code, payload?.details);
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true, signal } = options;
  const headers: Record<string, string> = {};

  if (auth) {
    const token = getAuthToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  let requestBody: BodyInit | undefined;
  if (body instanceof FormData) {
    requestBody = body;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    requestBody = JSON.stringify(body);
  }

  const response = await fetch(path, {
    method,
    headers,
    body: requestBody,
    signal,
  });

  if (!response.ok) {
    const apiErr = await parseErrorResponse(response);
    if (auth && (response.status === 401 || response.status === 403) && unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw apiErr;
  }

  return (await response.json()) as T;
}

function extractFilenameFromHeader(contentDisposition: string | null, fallback: string): string {
  if (!contentDisposition) {
    return fallback;
  }

  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(contentDisposition);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }

  const asciiMatch = /filename="([^"]+)"|filename=([^;\s]+)/i.exec(contentDisposition);
  const raw = asciiMatch?.[1] ?? asciiMatch?.[2];
  return raw ? raw.trim() : fallback;
}

export async function apiFetchBlob(
  path: string,
  fallbackFilename = 'archivo',
  signal?: AbortSignal,
): Promise<{ blob: Blob; filename: string; contentType: string }> {
  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(path, {
    method: 'GET',
    headers,
    signal,
  });

  if (!response.ok) {
    const apiErr = await parseErrorResponse(response);
    if ((response.status === 401 || response.status === 403) && unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw apiErr;
  }

  const filename = extractFilenameFromHeader(
    response.headers.get('Content-Disposition'),
    fallbackFilename,
  );
  const contentType = response.headers.get('Content-Type') ?? 'application/octet-stream';
  const blob = await response.blob();
  return { blob, filename, contentType };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function apiDownload(path: string, fallbackFilename: string): Promise<string> {
  const { blob, filename } = await apiFetchBlob(path, fallbackFilename);
  triggerBlobDownload(blob, filename);
  return filename;
}
