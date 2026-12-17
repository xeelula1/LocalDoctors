import { Router, type Request, type Response } from 'express';
import { authenticateDoctor } from '../auth/auth.middleware';
import { getDatabase } from '../database/connection';
import { dismissReminder, getUpcoming24hReminders } from './reminders.service';

const router = Router();

function parsePositiveInt(raw: string): number | null {
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function parseTzOffsetMinutes(raw: unknown): number | undefined | null {
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== 'string' || !/^-?\d+$/.test(raw.trim())) {
    return null;
  }
  const parsed = Number(raw.trim());
  return Number.isSafeInteger(parsed) && parsed >= -840 && parsed <= 840 ? parsed : null;
}

router.use(authenticateDoctor);

router.get('/', (req: Request, res: Response) => {
  const tzOffsetMinutes = parseTzOffsetMinutes(req.query.tzOffsetMinutes);
  if (tzOffsetMinutes === null) {
    res.status(400).json({ error: 'El parámetro tzOffsetMinutes no es válido.' });
    return;
  }

  try {
    const reminders = getUpcoming24hReminders(
      getDatabase(),
      req.doctor!.id,
      new Date(),
      tzOffsetMinutes
    );
    res.json({ reminders });
  } catch {
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
});

router.post('/:appointmentId/dismiss', (req: Request, res: Response) => {
  const appointmentId = parsePositiveInt(req.params.appointmentId);
  if (appointmentId === null) {
    res.status(400).json({ error: 'El identificador de cita no es válido.' });
    return;
  }

  try {
    const dismissed = dismissReminder(getDatabase(), req.doctor!.id, appointmentId);
    if (!dismissed) {
      res.status(404).json({ error: 'Cita no encontrada.' });
      return;
    }
    res.json({ dismissed: true });
  } catch {
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
});

export default router;
