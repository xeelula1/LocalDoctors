import type { NextFunction, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '../database/connection';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function sanitizeLogValue(value: string): string {
  return value.replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ');
}

/**
 * Records clinical reads, successful mutations, and auth failures into SQLite audit_log without PII.
 */
export function createAuditLogger(explicitDb?: DatabaseSync) {
  return function auditLoggerMiddleware(req: Request, res: Response, next: NextFunction): void {
    const originalJson = res.json.bind(res);
    let logged = false;

    const recordAuditEvent = (): void => {
      if (logged) {
        return;
      }

      const fullPath = `${req.baseUrl}${req.path}`;
      const isMutationSuccess =
        ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && res.statusCode < 400;
      const isAuthFailure = res.statusCode === 401 || res.statusCode === 403;
      const isClinicalRead =
        req.method === 'GET' &&
        res.statusCode < 400 &&
        (/^\/api\/(patients|appointments|reminders|guides|search|backup|recipes|recipe-templates)(\/|$)/.test(
          fullPath
        ) ||
          /^\/api\/.*\/(download|zip)(\/|$)/.test(fullPath));

      if (!isMutationSuccess && !isAuthFailure && !isClinicalRead) {
        return;
      }

      logged = true;

      try {
        const db =
          explicitDb ??
          (req.app?.locals?.db as DatabaseSync | undefined) ??
          getDatabase();
        const normalizedPath = fullPath.replace(/^\/api\//, '');
        const parts = normalizedPath.split('/').filter(Boolean);
        const resource = parts[0] || 'unknown';
        const resourceId = parts[1] && /^\d+$/.test(parts[1]) ? Number.parseInt(parts[1], 10) : null;
        const bodyFields = isPlainObject(req.body) ? Object.keys(req.body) : [];

        db.prepare(
          `INSERT INTO audit_log (user_id, action, resource, resource_id, details, ip_address)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          req.doctor?.id ?? null,
          req.method,
          resource,
          resourceId,
          JSON.stringify({ path: fullPath, statusCode: res.statusCode, fields: bodyFields }),
          req.ip || req.socket?.remoteAddress || null
        );
      } catch (err: unknown) {
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code)
            : 'UNKNOWN';
        console.error(
          `[AuditLogger] Error al escribir audit_log para ${sanitizeLogValue(req.method)} ${sanitizeLogValue(fullPath)} (${sanitizeLogValue(code)})`
        );
      }
    };

    res.json = function (this: Response, body: unknown): Response {
      recordAuditEvent();
      return originalJson(body);
    };

    res.on('finish', () => {
      recordAuditEvent();
    });

    next();
  };
}

export const auditLogger = createAuditLogger();
