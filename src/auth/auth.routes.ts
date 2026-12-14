import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { getDatabase } from '../database/connection';
import { authenticateDoctor } from './auth.middleware';
import { loginDoctorSchema, registerDoctorSchema } from './auth.schemas';
import {
  ConflictError,
  ForbiddenError,
  getDoctorById,
  getRecentSessions,
  loginDoctor,
  NotFoundError,
  registerDoctor,
  removeRecentSession,
  UnauthorizedError,
} from './auth.service';

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const AUTH_RATE_WINDOW_MS = 15 * 60 * 1000;
const AUTH_RATE_MAX_ATTEMPTS = 20;
const MAX_RATE_ENTRIES = 10_000;

function createAuthRateLimiter(
  windowMs = AUTH_RATE_WINDOW_MS,
  maxAttempts = AUTH_RATE_MAX_ATTEMPTS
) {
  const store = new Map<string, RateLimitEntry>();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of store.entries()) {
      if (entry.resetAt < now) {
        store.delete(key);
      }
    }
  }, 60_000);
  cleanupTimer.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    if (process.env.NODE_ENV === 'test') {
      next();
      return;
    }

    const clientKey = req.ip || req.socket.remoteAddress || 'local';
    const now = Date.now();
    let entry = store.get(clientKey);

    if (!entry || entry.resetAt < now) {
      if (!entry && store.size >= MAX_RATE_ENTRIES) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) {
          store.delete(oldestKey);
        }
      }
      entry = { count: 0, resetAt: now + windowMs };
      store.set(clientKey, entry);
    }

    entry.count += 1;
    res.setHeader('X-RateLimit-Limit', maxAttempts);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, maxAttempts - entry.count));
    res.setHeader('X-RateLimit-Reset', Math.ceil(entry.resetAt / 1000));

    if (entry.count > maxAttempts) {
      res.status(429).json({
        error: 'Demasiados intentos de autenticación. Intenta nuevamente más tarde.',
      });
      return;
    }

    next();
  };
}

const authRateLimiter = createAuthRateLimiter();
const router = Router();

router.post(
  '/register',
  authRateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    const parsed = registerDoctorSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'Datos de registro inválidos.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const result = await registerDoctor(getDatabase(), parsed.data);
      res.status(201).json(result);
    } catch (error: unknown) {
      if (error instanceof ConflictError) {
        res.status(409).json({ error: error.message });
        return;
      }
      res.status(500).json({ error: 'Error interno del servidor.' });
    }
  }
);

router.post(
  '/login',
  authRateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    const parsed = loginDoctorSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'Datos de inicio de sesión inválidos.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const result = await loginDoctor(getDatabase(), parsed.data);
      res.status(200).json(result);
    } catch (error: unknown) {
      if (error instanceof ForbiddenError) {
        res.status(403).json({ error: error.message });
        return;
      }
      if (error instanceof UnauthorizedError) {
        res.status(401).json({ error: error.message });
        return;
      }
      res.status(500).json({ error: 'Error interno del servidor.' });
    }
  }
);

router.get('/recent-sessions', (_req: Request, res: Response): void => {
  try {
    const sessions = getRecentSessions(getDatabase());
    res.status(200).json({ sessions });
  } catch {
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
});

router.delete('/recent-sessions/:doctorId', (req: Request, res: Response): void => {
  const doctorId = Number(req.params.doctorId);
  if (!Number.isInteger(doctorId) || doctorId <= 0) {
    res.status(400).json({ error: 'El identificador de doctor no es válido.' });
    return;
  }

  try {
    const deleted = removeRecentSession(getDatabase(), doctorId);
    res.status(200).json({ deleted });
  } catch {
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
});

router.get('/me', authenticateDoctor, (req: Request, res: Response): void => {
  try {
    const doctor = getDoctorById(getDatabase(), req.doctor!.id);
    res.status(200).json({ doctor });
  } catch (error: unknown) {
    if (error instanceof NotFoundError) {
      res.status(404).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
});

export default router;
