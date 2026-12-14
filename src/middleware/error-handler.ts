import type { NextFunction, Request, Response } from 'express';

export interface AppError extends Error {
  statusCode?: number;
  code?: string;
  type?: string;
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
    const codeLabel = err.code ? ` (${err.code})` : '';
    console.error(`[ErrorHandler] ${req.method} ${req.path} -> ${statusCode}${codeLabel}`);
    res.status(statusCode).json({ error: 'Error interno del servidor.' });
    return;
  }

  res.status(statusCode).json({
    error: err.message || 'Solicitud inválida.',
  });
}
