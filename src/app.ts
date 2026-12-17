import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import cors from 'cors';
import express, { type Express, type Request, type Response } from 'express';
import appointmentsRoutes from './appointments/appointments.routes';
import authRoutes from './auth/auth.routes';
import backupRoutes from './backup/backup.routes';
import { getConfig } from './config';
import { guidesRouter, patientFilesRouter } from './files/files.routes';
import { createAuditLogger } from './middleware/audit-logger';
import { errorHandler } from './middleware/error-handler';
import { rateLimiter } from './middleware/rate-limiter';
import remindersRoutes from './notifications/reminders.routes';
import patientsRoutes from './patients/patients.routes';
import { patientRecipesRouter, recipeTemplatesRouter } from './recipes/recipes.routes';
import searchRoutes from './search/search.routes';

export interface CreateAppOptions {
  db?: DatabaseSync;
  storageDir?: string;
  frontendDistDir?: string;
}

function resolveFrontendDistDir(override?: string): string {
  if (override) {
    return path.resolve(override);
  }

  const siblingPublic = path.resolve(__dirname, 'public');
  if (fs.existsSync(path.join(siblingPublic, 'index.html'))) {
    return siblingPublic;
  }

  return path.resolve(__dirname, '..', 'dist', 'public');
}

function resolveCorsOrigins(): string[] | false {
  const configuredOrigins = process.env.CORS_ORIGINS
    ?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (configuredOrigins && configuredOrigins.length > 0) {
    return configuredOrigins;
  }

  if (getConfig().nodeEnv === 'development') {
    return [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://localhost:3001',
      'http://127.0.0.1:3001',
    ];
  }

  return false;
}

/**
 * Assembles the Express application with LocalDoctors v2 API routes and optional SPA static serving.
 */
export function createApp(options?: CreateAppOptions): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
    );
    next();
  });

  app.locals.db = options?.db;
  app.locals.storageDir = options?.storageDir;

  app.use(
    cors({
      origin: resolveCorsOrigins(),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(rateLimiter);
  app.use(createAuditLogger(options?.db));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'ok',
      app: 'LocalDoctors',
      mode: 'local',
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/patients', patientsRoutes);
  app.use('/api/patients', patientFilesRouter);
  app.use('/api/patients', patientRecipesRouter);
  app.use('/api/recipe-templates', recipeTemplatesRouter);
  app.use('/api/appointments', appointmentsRoutes);
  app.use('/api/reminders', remindersRoutes);
  app.use('/api/guides', guidesRouter);
  app.use('/api/search', searchRoutes);
  app.use('/api/backup', backupRoutes);

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Recurso API no encontrado.' });
  });

  const frontendDistDir = resolveFrontendDistDir(options?.frontendDistDir);
  const indexHtmlPath = path.join(frontendDistDir, 'index.html');

  app.use(express.static(frontendDistDir));

  app.get('*', (req: Request, res: Response, next) => {
    if (req.path === '/api' || req.path.startsWith('/api/')) {
      next();
      return;
    }

    if (fs.existsSync(indexHtmlPath)) {
      res.sendFile(indexHtmlPath);
      return;
    }

    res.status(404).json({
      error: 'Frontend aún no compilado en dist/public.',
    });
  });

  app.use(errorHandler);

  return app;
}
