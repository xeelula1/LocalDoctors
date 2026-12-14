import type { NextFunction, Request, Response } from 'express';
import { getDatabase } from '../database/connection';
import { verifyDoctorToken } from './auth.service';

export interface AuthenticatedDoctor {
  id: number;
  email: string;
  username: string;
  name: string;
  role_title: string;
  role: 'doctor';
}

interface DoctorIdentityRow {
  id: number;
  email: string;
  username: string | null;
  role: 'doctor' | 'patient' | 'admin';
  name: string;
  role_title: string | null;
}

declare global {
  namespace Express {
    interface Request {
      doctor?: AuthenticatedDoctor;
    }
  }
}

/**
 * Validates the Bearer JWT and verifies an active doctor record in SQLite.
 */
export function authenticateDoctor(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token de autenticación requerido.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Token de autenticación requerido.' });
    return;
  }

  let payloadDoctorId: number;
  try {
    const payload = verifyDoctorToken(token);
    payloadDoctorId = payload.doctorId;
  } catch {
    res.status(401).json({ error: 'Token inválido o expirado.' });
    return;
  }

  const db = getDatabase();
  const user = db
    .prepare(
      'SELECT id, email, username, role, name, role_title FROM users WHERE id = ?'
    )
    .get(payloadDoctorId) as unknown as DoctorIdentityRow | undefined;

  if (!user) {
    res.status(401).json({ error: 'Sesión inválida o cuenta inexistente.' });
    return;
  }

  if (user.role !== 'doctor') {
    res.status(403).json({
      error: 'Acceso denegado: solo las cuentas de doctor pueden iniciar sesión.',
    });
    return;
  }

  req.doctor = {
    id: Number(user.id),
    email: user.email,
    username: user.username?.trim() || user.email,
    name: user.name,
    role_title: user.role_title?.trim() || 'Médico',
    role: 'doctor',
  };

  next();
}
