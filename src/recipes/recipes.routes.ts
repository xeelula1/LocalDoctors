import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { authenticateDoctor } from '../auth/auth.middleware';
import { getConfig } from '../config';
import { getDatabase } from '../database/connection';
import { BadRequestError, PayloadTooLargeError } from '../files/file-validator';
import {
  createPatientRecipeSchema,
  type RecipeMargins,
  updateRecipeTemplateSchema,
} from './recipes.schemas';
import {
  MAX_TEMPLATE_SIZE_BYTES,
  NotFoundError,
  deleteRecipeTemplate,
  emitPatientRecipe,
  getPatientRecipeForDownload,
  getRecipeTemplateFile,
  listPatientRecipes,
  listRecipeTemplates,
  saveRecipeTemplate,
  updateRecipeTemplate,
} from './recipes.service';

function cleanupTempFile(filePath: string | undefined): void {
  if (filePath && fs.existsSync(filePath)) {
    fs.rmSync(filePath, { force: true });
  }
}

function resolveDb(req: Request): DatabaseSync {
  return (req.app.locals.db as DatabaseSync | undefined) ?? getDatabase();
}

function resolveStorageDir(req: Request): string {
  return (req.app.locals.storageDir as string | undefined) ?? getConfig().storageDir;
}

const uploadTemplateMiddleware = multer({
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
    fileSize: MAX_TEMPLATE_SIZE_BYTES,
    files: 1,
  },
}).single('file');

function handleTemplateUpload(req: Request, res: Response, next: NextFunction): void {
  uploadTemplateMiddleware(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }

    cleanupTempFile(req.file?.path);

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          error: 'La plantilla excede el tamaño máximo permitido de 25 MB.',
          code: 'FILE_TOO_LARGE',
        });
        return;
      }

      res.status(400).json({
        error: 'Error al procesar la plantilla adjunta.',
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

function streamRecipeFile(
  res: Response,
  fullPath: string,
  fileName: string,
  mimeType: string,
  inlineRequested: boolean
): void {
  const asciiFallback = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '_');
  const encodedUtf8 = encodeURIComponent(fileName);
  const dispositionType =
    inlineRequested && mimeType === 'application/pdf' ? 'inline' : 'attachment';

  res.status(200);
  res.setHeader('Content-Type', mimeType);
  res.setHeader(
    'Content-Disposition',
    `${dispositionType}; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`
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

function parseMarginsField(raw: unknown): Partial<RecipeMargins> | undefined {
  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }

  let parsedValue: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsedValue = JSON.parse(raw);
    } catch {
      throw new BadRequestError(
        'El campo "margins" debe ser un objeto JSON válido.',
        'INVALID_MARGINS_JSON'
      );
    }
  }

  if (typeof parsedValue !== 'object' || parsedValue === null || Array.isArray(parsedValue)) {
    throw new BadRequestError('El campo "margins" debe ser un objeto JSON válido.', 'INVALID_MARGINS');
  }

  return parsedValue as Partial<RecipeMargins>;
}

function parseActivateField(raw: unknown): boolean | undefined {
  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }
  if (typeof raw === 'boolean') {
    return raw;
  }
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') {
      return true;
    }
    if (normalized === 'false' || normalized === '0') {
      return false;
    }
  }
  return undefined;
}

export const recipeTemplatesRouter = Router();
recipeTemplatesRouter.use(authenticateDoctor);

recipeTemplatesRouter.get('/', (req: Request, res: Response) => {
  try {
    const templates = listRecipeTemplates(resolveDb(req), req.doctor!.id);
    res.json({ templates });
  } catch (err) {
    handleRouteError(res, err);
  }
});

recipeTemplatesRouter.post('/', handleTemplateUpload, async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Debe adjuntar una plantilla en el campo "file".' });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name : undefined;
    const margins = parseMarginsField(req.body?.margins);
    const activate = parseActivateField(req.body?.activate ?? req.body?.is_active);

    const template = await saveRecipeTemplate(
      resolveDb(req),
      resolveStorageDir(req),
      req.doctor!.id,
      req.file,
      { name, margins, activate }
    );

    res.status(201).json({ template });
  } catch (err) {
    handleRouteError(res, err);
  } finally {
    cleanupTempFile(req.file?.path);
  }
});

recipeTemplatesRouter.patch('/:id', (req: Request, res: Response) => {
  const templateId = parsePositiveInt(req.params.id);
  if (templateId === null) {
    res.status(400).json({ error: 'El identificador de plantilla no es válido.' });
    return;
  }

  const parsed = updateRecipeTemplateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Datos inválidos para actualizar la plantilla.',
    });
    return;
  }

  try {
    const template = updateRecipeTemplate(
      resolveDb(req),
      req.doctor!.id,
      templateId,
      parsed.data
    );
    res.json({ template });
  } catch (err) {
    handleRouteError(res, err);
  }
});

recipeTemplatesRouter.get('/:id/file', (req: Request, res: Response) => {
  const templateId = parsePositiveInt(req.params.id);
  if (templateId === null) {
    res.status(400).json({ error: 'El identificador de plantilla no es válido.' });
    return;
  }

  try {
    const { fullPath, template, mimeType } = getRecipeTemplateFile(
      resolveDb(req),
      resolveStorageDir(req),
      req.doctor!.id,
      templateId
    );
    const inlineRequested = req.query.inline === '1' || req.query.inline === 'true';
    streamRecipeFile(res, fullPath, template.original_name, mimeType, inlineRequested);
  } catch (err) {
    handleRouteError(res, err);
  }
});

recipeTemplatesRouter.delete('/:id', (req: Request, res: Response) => {
  const templateId = parsePositiveInt(req.params.id);
  if (templateId === null) {
    res.status(400).json({ error: 'El identificador de plantilla no es válido.' });
    return;
  }

  try {
    deleteRecipeTemplate(resolveDb(req), resolveStorageDir(req), req.doctor!.id, templateId);
    res.json({ deleted: true });
  } catch (err) {
    handleRouteError(res, err);
  }
});

export const patientRecipesRouter = Router();
patientRecipesRouter.use(authenticateDoctor);

patientRecipesRouter.get('/:patientId/recipes', (req: Request, res: Response) => {
  const patientId = parsePositiveInt(req.params.patientId);
  if (patientId === null) {
    res.status(400).json({ error: 'El identificador de paciente no es válido.' });
    return;
  }

  try {
    const recipes = listPatientRecipes(resolveDb(req), req.doctor!.id, patientId);
    res.json({ recipes });
  } catch (err) {
    handleRouteError(res, err);
  }
});

patientRecipesRouter.post('/:patientId/recipes', async (req: Request, res: Response) => {
  const patientId = parsePositiveInt(req.params.patientId);
  if (patientId === null) {
    res.status(400).json({ error: 'El identificador de paciente no es válido.' });
    return;
  }

  const parsed = createPatientRecipeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Datos inválidos para emitir el récipe.',
    });
    return;
  }

  try {
    const recipe = await emitPatientRecipe(
      resolveDb(req),
      resolveStorageDir(req),
      req.doctor!.id,
      patientId,
      parsed.data
    );
    res.status(201).json({ recipe });
  } catch (err) {
    handleRouteError(res, err);
  }
});

patientRecipesRouter.get('/:patientId/recipes/:recipeId/download', (req: Request, res: Response) => {
  const patientId = parsePositiveInt(req.params.patientId);
  const recipeId = parsePositiveInt(req.params.recipeId);
  if (patientId === null || recipeId === null) {
    res.status(400).json({ error: 'Identificadores de paciente o récipe inválidos.' });
    return;
  }

  try {
    const { fullPath, recipe, mimeType } = getPatientRecipeForDownload(
      resolveDb(req),
      resolveStorageDir(req),
      req.doctor!.id,
      patientId,
      recipeId
    );
    const inlineRequested = req.query.inline === '1' || req.query.inline === 'true';
    streamRecipeFile(res, fullPath, recipe.original_name, mimeType, inlineRequested);
  } catch (err) {
    handleRouteError(res, err);
  }
});
