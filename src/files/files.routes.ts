import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { authenticateDoctor } from '../auth/auth.middleware';
import { getConfig } from '../config';
import { getDatabase } from '../database/connection';
import {
  BadRequestError,
  MAX_FILE_SIZE_BYTES,
  PayloadTooLargeError,
} from './file-validator';
import {
  NotFoundError,
  deleteDoctorGuide,
  deletePatientFile,
  getDoctorGuideForDownload,
  getPatientFileForDownload,
  listDoctorGuides,
  listPatientFiles,
  saveDoctorGuide,
  savePatientFile,
  streamPatientZip,
} from './files.service';

function cleanupTempFile(filePath: string | undefined): void {
  if (filePath && fs.existsSync(filePath)) {
    fs.rmSync(filePath, { force: true });
  }
}

const uploadSingleMiddleware = multer({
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
    filename: (_req, file, cb) => {
      const ext = path
        .extname(file.originalname || '')
        .toLowerCase()
        .replace(/[^a-z0-9.]/g, '')
        .slice(0, 16);
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 1,
  },
}).single('file');

function handleSingleFileUpload(req: Request, res: Response, next: NextFunction): void {
  uploadSingleMiddleware(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }

    cleanupTempFile(req.file?.path);

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          error: 'El archivo excede el tamaño máximo permitido de 200 MB.',
          code: 'FILE_TOO_LARGE',
        });
        return;
      }

      res.status(400).json({
        error: 'Error al procesar el archivo adjunto.',
        code: err.code,
      });
      return;
    }

    res.status(400).json({ error: 'Solicitud multipart inválida.' });
  });
}

function parsePositiveInt(raw: string): number | null {
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function handleRouteError(res: Response, err: unknown): void {
  if (err instanceof BadRequestError) {
    res.status(400).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof PayloadTooLargeError) {
    res.status(413).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof NotFoundError) {
    res.status(404).json({ error: err.message, code: err.code });
    return;
  }

  if (!res.headersSent) {
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
}

function streamFileDownload(
  res: Response,
  fullPath: string,
  fileName: string,
  mimeType: string
): void {
  const asciiFallback = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '_');
  const encodedUtf8 = encodeURIComponent(fileName);

  res.status(200);
  res.setHeader('Content-Type', mimeType);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const stream = fs.createReadStream(fullPath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.status(500).json({ error: 'No se pudo leer el archivo solicitado.' });
    } else {
      res.destroy();
    }
  });
  stream.pipe(res);
}

export const patientFilesRouter = Router();
patientFilesRouter.use(authenticateDoctor);

patientFilesRouter.get('/:patientId/files', (req: Request, res: Response) => {
  const patientId = parsePositiveInt(req.params.patientId);
  if (patientId === null) {
    res.status(400).json({ error: 'El identificador de paciente no es válido.' });
    return;
  }

  try {
    const files = listPatientFiles(getDatabase(), req.doctor!.id, patientId);
    res.json({ files });
  } catch (err) {
    handleRouteError(res, err);
  }
});

patientFilesRouter.post(
  '/:patientId/files',
  handleSingleFileUpload,
  (req: Request, res: Response) => {
    try {
      const patientId = parsePositiveInt(req.params.patientId);
      if (patientId === null) {
        res.status(400).json({ error: 'El identificador de paciente no es válido.' });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: 'Debe adjuntar un archivo en el campo "file".' });
        return;
      }

      const rawFileDate = typeof req.body?.file_date === 'string' ? req.body.file_date : undefined;

      const file = savePatientFile(
        getDatabase(),
        getConfig().storageDir,
        req.doctor!.id,
        patientId,
        req.file,
        rawFileDate
      );
      res.status(201).json({ file });
    } catch (err) {
      handleRouteError(res, err);
    } finally {
      cleanupTempFile(req.file?.path);
    }
  }
);

patientFilesRouter.get('/:patientId/files/export-zip', async (req: Request, res: Response) => {
  const patientId = parsePositiveInt(req.params.patientId);
  if (patientId === null) {
    res.status(400).json({ error: 'El identificador de paciente no es válido.' });
    return;
  }

  try {
    await streamPatientZip(
      getDatabase(),
      getConfig().storageDir,
      req.doctor!.id,
      patientId,
      res
    );
  } catch (err) {
    handleRouteError(res, err);
  }
});

patientFilesRouter.get('/:patientId/files/:fileId/download', (req: Request, res: Response) => {
  const patientId = parsePositiveInt(req.params.patientId);
  const fileId = parsePositiveInt(req.params.fileId);
  if (patientId === null || fileId === null) {
    res.status(400).json({ error: 'Los identificadores proporcionados no son válidos.' });
    return;
  }

  try {
    const { fullPath, file } = getPatientFileForDownload(
      getDatabase(),
      getConfig().storageDir,
      req.doctor!.id,
      patientId,
      fileId
    );
    streamFileDownload(res, fullPath, file.original_name, file.mime_type);
  } catch (err) {
    handleRouteError(res, err);
  }
});

patientFilesRouter.delete('/:patientId/files/:fileId', (req: Request, res: Response) => {
  const patientId = parsePositiveInt(req.params.patientId);
  const fileId = parsePositiveInt(req.params.fileId);
  if (patientId === null || fileId === null) {
    res.status(400).json({ error: 'Los identificadores proporcionados no son válidos.' });
    return;
  }

  try {
    deletePatientFile(
      getDatabase(),
      getConfig().storageDir,
      req.doctor!.id,
      patientId,
      fileId
    );
    res.json({ deleted: true });
  } catch (err) {
    handleRouteError(res, err);
  }
});

export const guidesRouter = Router();
guidesRouter.use(authenticateDoctor);

guidesRouter.get('/', (req: Request, res: Response) => {
  const category = typeof req.query.category === 'string' ? req.query.category : undefined;
  try {
    const guides = listDoctorGuides(getDatabase(), req.doctor!.id, category);
    res.json({ guides });
  } catch (err) {
    handleRouteError(res, err);
  }
});

guidesRouter.post('/', handleSingleFileUpload, (req: Request, res: Response) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Debe adjuntar un archivo en el campo "file".' });
      return;
    }

    const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
    const category = typeof req.body?.category === 'string' ? req.body.category : undefined;
    const fileDate = typeof req.body?.file_date === 'string' ? req.body.file_date : undefined;

    const guide = saveDoctorGuide(getDatabase(), getConfig().storageDir, req.doctor!.id, req.file, {
      title,
      category,
      fileDate,
    });
    res.status(201).json({ guide });
  } catch (err) {
    handleRouteError(res, err);
  } finally {
    cleanupTempFile(req.file?.path);
  }
});

guidesRouter.get('/:guideId/download', (req: Request, res: Response) => {
  const guideId = parsePositiveInt(req.params.guideId);
  if (guideId === null) {
    res.status(400).json({ error: 'El identificador de guía no es válido.' });
    return;
  }

  try {
    const { fullPath, guide } = getDoctorGuideForDownload(
      getDatabase(),
      getConfig().storageDir,
      req.doctor!.id,
      guideId
    );
    streamFileDownload(res, fullPath, guide.original_name, guide.mime_type);
  } catch (err) {
    handleRouteError(res, err);
  }
});

guidesRouter.delete('/:guideId', (req: Request, res: Response) => {
  const guideId = parsePositiveInt(req.params.guideId);
  if (guideId === null) {
    res.status(400).json({ error: 'El identificador de guía no es válido.' });
    return;
  }

  try {
    deleteDoctorGuide(getDatabase(), getConfig().storageDir, req.doctor!.id, guideId);
    res.json({ deleted: true });
  } catch (err) {
    handleRouteError(res, err);
  }
});

const filesRouter = Router();
filesRouter.use('/patients', patientFilesRouter);
filesRouter.use('/guides', guidesRouter);

export default filesRouter;
