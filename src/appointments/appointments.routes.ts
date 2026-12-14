import { Router, type Request, type Response } from 'express';
import { authenticateDoctor } from '../auth/auth.middleware';
import { getDatabase } from '../database/connection';
import { createAppointmentSchema, updateAppointmentSchema } from './appointments.schemas';
import {
  NotFoundError,
  createAppointment,
  listAppointments,
  updateAppointment,
} from './appointments.service';

const router = Router();

function parsePositiveInt(raw: string): number | null {
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

router.use(authenticateDoctor);

router.get('/', (req: Request, res: Response) => {
  const rawScope = req.query.scope;
  let scope: 'pending' | 'history' | 'all' | undefined;
  if (rawScope !== undefined) {
    if (rawScope !== 'pending' && rawScope !== 'history' && rawScope !== 'all') {
      res.status(400).json({ error: 'El parámetro scope debe ser pending, history o all.' });
      return;
    }
    scope = rawScope;
  }

  const rawPatientId = req.query.patientId;
  let patientId: number | undefined;
  if (rawPatientId !== undefined) {
    if (typeof rawPatientId !== 'string') {
      res.status(400).json({ error: 'El parámetro patientId no es válido.' });
      return;
    }
    const parsedPatientId = parsePositiveInt(rawPatientId);
    if (parsedPatientId === null) {
      res.status(400).json({ error: 'El parámetro patientId no es válido.' });
      return;
    }
    patientId = parsedPatientId;
  }

  try {
    const appointments = listAppointments(getDatabase(), req.doctor!.id, {
      scope,
      patientId,
    });
    res.json({ appointments });
  } catch {
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
});

router.post('/', (req: Request, res: Response) => {
  const parsed = createAppointmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Datos de la cita inválidos.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  try {
    const appointment = createAppointment(getDatabase(), req.doctor!.id, parsed.data);
    res.status(201).json({ appointment });
  } catch (error: unknown) {
    if (error instanceof NotFoundError) {
      res.status(404).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
});

router.patch('/:id', (req: Request, res: Response) => {
  const appointmentId = parsePositiveInt(req.params.id);
  if (appointmentId === null) {
    res.status(400).json({ error: 'El identificador de cita no es válido.' });
    return;
  }

  const parsed = updateAppointmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Datos de actualización de cita inválidos.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  try {
    const appointment = updateAppointment(
      getDatabase(),
      req.doctor!.id,
      appointmentId,
      parsed.data
    );
    res.json({ appointment });
  } catch (error: unknown) {
    if (error instanceof NotFoundError) {
      res.status(404).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
});

export default router;
