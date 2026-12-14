import type { NextFunction, Request, Response } from 'express';
import { getConfig } from '../config';

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const MAX_ENTRIES = 10_000;
const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_REQUESTS = 500;
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 20;

function parsePositiveIntEnv(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function pruneExpired(store: Map<string, RateLimitEntry>, now: number): void {
  for (const [key, entry] of store.entries()) {
    if (entry.resetAt < now) {
      store.delete(key);
    }
  }
}

/**
 * Creates an in-memory sliding-window IP rate limiter compatible with LocalDoctors v2 config.
 */
export function createRateLimiter(windowMs: number, max: number) {
  const store = new Map<string, RateLimitEntry>();

  const cleanupTimer = setInterval(() => {
    pruneExpired(store, Date.now());
  }, 60_000);
  cleanupTimer.unref();

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    if (getConfig().nodeEnv === 'test') {
      next();
      return;
    }

    const ip = req.ip || req.socket?.remoteAddress || 'local';
    const now = Date.now();

    let entry = store.get(ip);
    if (!entry || entry.resetAt < now) {
      if (!entry && store.size >= MAX_ENTRIES) {
        pruneExpired(store, now);
        if (store.size >= MAX_ENTRIES) {
          const oldestKey = store.keys().next().value;
          if (oldestKey !== undefined) {
            store.delete(oldestKey);
          }
        }
      }
      entry = { count: 0, resetAt: now + windowMs };
      store.set(ip, entry);
    }

    entry.count += 1;

    res.setHeader('X-RateLimit-Limit', max);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, max - entry.count));
    res.setHeader('X-RateLimit-Reset', Math.ceil(entry.resetAt / 1000));

    if (entry.count > max) {
      res.status(429).json({
        error: 'Demasiadas solicitudes. Intenta nuevamente más tarde.',
      });
      return;
    }

    next();
  };
}

export const rateLimiter = createRateLimiter(
  parsePositiveIntEnv(process.env.RATE_LIMIT_WINDOW_MS, DEFAULT_WINDOW_MS),
  parsePositiveIntEnv(process.env.RATE_LIMIT_MAX, DEFAULT_MAX_REQUESTS)
);

export const authRateLimiter = createRateLimiter(AUTH_WINDOW_MS, AUTH_MAX_ATTEMPTS);
