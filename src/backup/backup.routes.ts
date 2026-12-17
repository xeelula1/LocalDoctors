import crypto from 'node:crypto';
import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { Router, type Express, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { authenticateDoctor } from '../auth/auth.middleware';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../auth/auth.service';
import { getConfig } from '../config';
import { getDatabase } from '../database/connection';
import { BadRequestError, PayloadTooLargeError } from '../files/file-validator';
import { authRateLimiter } from '../middleware/rate-limiter';
import { exportDoctorBackupZip, restoreDoctorBackupZip } from './backup.service';

const router = Router();

function cleanupTempFile(filePath: string | undefined): void {
  if (filePath && fs.existsSync(filePath)) {
    fs.rmSync(filePath, { force: true });
  }
}

function getUploadedBackupFile(req: Request): Express.Multer.File | undefined {
  if (req.file) {
    return req.file;
  }
  const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
  return filesMap?.backup?.[0] ?? filesMap?.file?.[0];
}

function cleanupRequestFiles(req: Request): void {
  cleanupTempFile(req.file?.path);
  const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
  if (filesMap) {
    for (const fileList of Object.values(filesMap)) {
      for (const file of fileList) {
        cleanupTempFile(file.path);
      }
    }
  }
}

function resolveDb(req: Request): DatabaseSync {
  return (req.app.locals.db as DatabaseSync | undefined) ?? getDatabase();
}

function resolveStorageDir(req: Request): string {
  return (req.app.locals.storageDir as string | undefined) ?? getConfig().storageDir;
}

const uploadBackupMiddleware = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        const tmpDir = getConfig().tmpDir;
        fs.mkdirSync(tmpDir, { recursive: true });
        cb(null, tmpDir);
      } catch (err) {
        cb(err as Error, '');
      }
    },
    filename: (_req, _file, cb) => {
      cb(null, `${crypto.randomUUID()}.zip`);
    },
  }),
  limits: {
    fileSize: getConfig().backupMaxZipBytes,
    files: 1,
  },
}).fields([
  { name: 'backup', maxCount: 1 },
  { name: 'file', maxCount: 1 },
]);

function handleBackupUpload(req: Request, res: Response, next: NextFunction): void {
  uploadBackupMiddleware(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }

    cleanupRequestFiles(req);

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          error: 'El archivo de respaldo excede el tamaño máximo permitido.',
          code: 'FILE_TOO_LARGE',
        });
        return;
      }

      res.status(400).json({
        error: 'Error al procesar el archivo de respaldo adjunto.',
        code: err.code,
      });
      return;
    }

    res.status(400).json({ error: 'Solicitud multipart inválida.' });
  });
}

function handleRouteError(res: Response, next: NextFunction, err: unknown): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err instanceof BadRequestError) {
    res.status(400).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof UnauthorizedError) {
    res.status(401).json({ error: err.message });
    return;
  }
  if (err instanceof ForbiddenError) {
    res.status(403).json({ error: err.message });
    return;
  }
  if (err instanceof NotFoundError) {
    res.status(404).json({ error: err.message });
    return;
  }
  if (err instanceof ConflictError) {
    res.status(409).json({ error: err.message });
    return;
  }
  if (err instanceof PayloadTooLargeError) {
    res.status(413).json({ error: err.message, code: err.code });
    return;
  }

  next(err);
}

router.get(
  '/export',
  authenticateDoctor,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await exportDoctorBackupZip(
        resolveDb(req),
        resolveStorageDir(req),
        req.doctor!.id,
        res
      );
    } catch (err) {
      handleRouteError(res, next, err);
    }
  }
);

router.post(
  '/restore',
  authRateLimiter,
  handleBackupUpload,
  async (req: Request, res: Response, next: NextFunction) => {
    const uploadedFile = getUploadedBackupFile(req);
    try {
      if (!uploadedFile || !uploadedFile.path) {
        throw new BadRequestError(
          'Debe adjuntar un archivo .zip de respaldo en el campo "backup" o "file".',
          'MISSING_FILE'
        );
      }

      const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!rawPassword) {
        throw new BadRequestError(
          'Debe ingresar la contraseña del doctor para restaurar la copia de seguridad.',
          'MISSING_PASSWORD'
        );
      }

      const restored = await restoreDoctorBackupZip(
        resolveDb(req),
        resolveStorageDir(req),
        uploadedFile.path,
        rawPassword
      );
      res.status(200).json(restored);
    } catch (err) {
      handleRouteError(res, next, err);
    } finally {
      cleanupRequestFiles(req);
    }
  }
);

export default router;
