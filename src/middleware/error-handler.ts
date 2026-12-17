import type { NextFunction, Request, Response } from 'express';

export interface AppError extends Error {
  statusCode?: number;
  code?: string;
  type?: string;
}

function sanitizeLogValue(value: string): string {
  return value.replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ');
}

/**
 * Global Express error handler that sanitizes internal failures and formats JSON errors.
 */
export function errorHandler(
  err: AppError,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    res.status(400).json({ error: 'JSON inválido en el cuerpo de la solicitud.' });
    return;
  }

  if (err.type === 'entity.too.large') {
    res.status(413).json({ error: 'El contenido enviado excede el tamaño máximo permitido.' });
    return;
  }

  const statusCode = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;

  if (statusCode >= 500) {
    const codeLabel = err.code ? ` (${sanitizeLogValue(String(err.code))})` : '';
    console.error(
      `[ErrorHandler] ${sanitizeLogValue(req.method)} ${sanitizeLogValue(req.path)} -> ${statusCode}${codeLabel}`
    );
    res.status(statusCode).json({ error: 'Error interno del servidor.' });
    return;
  }

  res.status(statusCode).json({
    error: err.message || 'Solicitud inválida.',
  });
}
