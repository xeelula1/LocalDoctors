import { Router, type Request, type Response } from 'express';
import { authenticateDoctor } from '../auth/auth.middleware';
import { getDatabase } from '../database/connection';
import { createPatientSchema, updatePatientSchema } from './patients.schemas';
import {
  NotFoundError,
  createPatient,
  getPatientDetail,
  listPatientsByDoctor,
  softDeletePatient,
  updatePatient,
} from './patients.service';

const router = Router();

function parsePatientId(rawId: string): number | null {
  if (!/^\d+$/.test(rawId)) {
    return null;
  }
  const parsed = Number(rawId);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

router.use(authenticateDoctor);

router.get('/', (req: Request, res: Response) => {
  try {
    const query = typeof req.query.q === 'string' ? req.query.q : undefined;
    const patients = listPatientsByDoctor(getDatabase(), req.doctor!.id, query);
    res.json({ patients });
  } catch {
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
});

router.post('/', (req: Request, res: Response) => {
  const parsed = createPatientSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Datos del paciente inválidos.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  try {
    const patient = createPatient(getDatabase(), req.doctor!.id, parsed.data);
    res.status(201).json({ patient });
  } catch {
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
});

router.get('/:id', (req: Request, res: Response) => {
  const patientId = parsePatientId(req.params.id);
  if (patientId === null) {
    res.status(400).json({ error: 'El identificador de paciente no es válido.' });
    return;
  }

  try {
    const detail = getPatientDetail(getDatabase(), req.doctor!.id, patientId);
    res.json(detail);
  } catch (error: unknown) {
    if (error instanceof NotFoundError) {
      res.status(404).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
});

router.patch('/:id', (req: Request, res: Response) => {
  const patientId = parsePatientId(req.params.id);
  if (patientId === null) {
    res.status(400).json({ error: 'El identificador de paciente no es válido.' });
    return;
  }

  const parsed = updatePatientSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Datos de actualización inválidos.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  try {
    const patient = updatePatient(getDatabase(), req.doctor!.id, patientId, parsed.data);
    res.json({ patient });
  } catch (error: unknown) {
    if (error instanceof NotFoundError) {
      res.status(404).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
});

router.delete('/:id', (req: Request, res: Response) => {
  const patientId = parsePatientId(req.params.id);
  if (patientId === null) {
    res.status(400).json({ error: 'El identificador de paciente no es válido.' });
    return;
  }

  try {
    softDeletePatient(getDatabase(), req.doctor!.id, patientId);
    res.json({ deleted: true });
  } catch (error: unknown) {
    if (error instanceof NotFoundError) {
      res.status(404).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
});

export default router;
