import { Router, type Request, type Response } from 'express';
import { authenticateDoctor } from '../auth/auth.middleware';
import { getDatabase } from '../database/connection';

export interface SearchActionItem {
  id: string;
  label: string;
  description: string;
  route: string;
  keywords: string[];
}

export interface SearchResponseDTO {
  patients: Array<{
    id: number;
    full_name: string;
    email: string | null;
    phone: string | null;
    blood_type: string | null;
    allergies: string | null;
  }>;
  appointments: Array<{
    id: number;
    patient_id: number;
    patient_name: string;
    date_time: string;
    status: string;
    reason: string;
    notes: string | null;
  }>;
  files: Array<{
    id: number;
    patient_id: number;
    patient_name: string;
    original_name: string;
    stored_name: string;
    relative_path: string;
    extension: string;
    file_date: string;
  }>;
  guides: Array<{
    id: number;
    title: string;
    category: string;
    original_name: string;
    stored_name: string;
    relative_path: string;
    extension: string;
    file_date: string;
  }>;
  actions: SearchActionItem[];
}

const QUICK_ACTIONS: SearchActionItem[] = [
  {
    id: 'new-patient',
    label: 'Nuevo paciente',
    description: 'Registrar un nuevo expediente clínico',
    route: '/patients/new',
    keywords: ['paciente', 'registrar', 'nuevo', 'expediente'],
  },
  {
    id: 'new-appointment',
    label: 'Nueva consulta',
    description: 'Programar una consulta médica',
    route: '/appointments/new',
    keywords: ['consulta', 'cita', 'agenda', 'nueva'],
  },
  {
    id: 'upload-patient-file',
    label: 'Subir archivo de paciente',
    description: 'Adjuntar estudios o recetas al expediente',
    route: '/patients',
    keywords: ['archivo', 'pdf', 'imagen', 'subir', 'expediente'],
  },
  {
    id: 'upload-guide',
    label: 'Subir guía clínica personal',
    description: 'Guardar protocolo o guía médica de referencia',
    route: '/guides',
    keywords: ['guia', 'protocolo', 'manual', 'subir'],
  },
  {
    id: 'view-reminders',
    label: 'Recordatorios próximos (24h)',
    description: 'Revisar citas confirmadas o pendientes en las próximas 24 horas',
    route: '/reminders',
    keywords: ['recordatorio', '24h', 'alerta', 'cita'],
  },
];

function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

const router = Router();
router.use(authenticateDoctor);

router.get('/', (req: Request, res: Response) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';

  if (!rawQuery) {
    const emptyResponse: SearchResponseDTO = {
      patients: [],
      appointments: [],
      files: [],
      guides: [],
      actions: QUICK_ACTIONS,
    };
    res.json(emptyResponse);
    return;
  }

  try {
    const db = getDatabase();
    const doctorId = req.doctor!.id;
    const likePattern = `%${escapeLikePattern(rawQuery.toLowerCase())}%`;

    const patients = db
      .prepare(
        `SELECT id, full_name, email, phone, blood_type, allergies
         FROM patients
         WHERE assigned_doctor_id = ?
           AND deleted_at IS NULL
           AND (
             LOWER(full_name) LIKE ? ESCAPE '\\'
             OR LOWER(COALESCE(email, '')) LIKE ? ESCAPE '\\'
             OR LOWER(COALESCE(phone, '')) LIKE ? ESCAPE '\\'
             OR LOWER(COALESCE(allergies, '')) LIKE ? ESCAPE '\\'
             OR LOWER(COALESCE(clinical_summary, '')) LIKE ? ESCAPE '\\'
           )
         ORDER BY full_name ASC
         LIMIT 20`
      )
      .all(
        doctorId,
        likePattern,
        likePattern,
        likePattern,
        likePattern,
        likePattern
      ) as unknown as SearchResponseDTO['patients'];

    const appointments = db
      .prepare(
        `SELECT
           a.id,
           a.patient_id,
           p.full_name AS patient_name,
           a.date_time,
           a.status,
           a.reason,
           a.notes
         FROM appointments a
         INNER JOIN patients p ON p.id = a.patient_id
         WHERE a.doctor_id = ?
           AND p.assigned_doctor_id = ?
           AND p.deleted_at IS NULL
           AND (
             LOWER(a.reason) LIKE ? ESCAPE '\\'
             OR LOWER(COALESCE(a.notes, '')) LIKE ? ESCAPE '\\'
             OR LOWER(p.full_name) LIKE ? ESCAPE '\\'
             OR LOWER(a.status) LIKE ? ESCAPE '\\'
           )
         ORDER BY datetime(a.date_time) DESC, a.id DESC
         LIMIT 20`
      )
      .all(
        doctorId,
        doctorId,
        likePattern,
        likePattern,
        likePattern,
        likePattern
      ) as unknown as SearchResponseDTO['appointments'];

    const files = db
      .prepare(
        `SELECT
           pf.id,
           pf.patient_id,
           p.full_name AS patient_name,
           pf.original_name,
           pf.stored_name,
           pf.relative_path,
           pf.extension,
           pf.file_date
         FROM patient_files pf
         INNER JOIN patients p ON p.id = pf.patient_id
         WHERE pf.doctor_id = ?
           AND p.assigned_doctor_id = ?
           AND p.deleted_at IS NULL
           AND (
             LOWER(pf.original_name) LIKE ? ESCAPE '\\'
             OR LOWER(pf.stored_name) LIKE ? ESCAPE '\\'
             OR LOWER(pf.extension) LIKE ? ESCAPE '\\'
             OR LOWER(p.full_name) LIKE ? ESCAPE '\\'
           )
         ORDER BY pf.file_date DESC, pf.id DESC
         LIMIT 20`
      )
      .all(
        doctorId,
        doctorId,
        likePattern,
        likePattern,
        likePattern,
        likePattern
      ) as unknown as SearchResponseDTO['files'];

    const guides = db
      .prepare(
        `SELECT
           id,
           title,
           category,
           original_name,
           stored_name,
           relative_path,
           extension,
           file_date
         FROM doctor_guides
         WHERE doctor_id = ?
           AND (
             LOWER(title) LIKE ? ESCAPE '\\'
             OR LOWER(category) LIKE ? ESCAPE '\\'
             OR LOWER(original_name) LIKE ? ESCAPE '\\'
             OR LOWER(stored_name) LIKE ? ESCAPE '\\'
           )
         ORDER BY file_date DESC, id DESC
         LIMIT 20`
      )
      .all(
        doctorId,
        likePattern,
        likePattern,
        likePattern,
        likePattern
      ) as unknown as SearchResponseDTO['guides'];

    const normalizedQuery = rawQuery.toLowerCase();
    const actions = QUICK_ACTIONS.filter(
      (action) =>
        action.label.toLowerCase().includes(normalizedQuery) ||
        action.description.toLowerCase().includes(normalizedQuery) ||
        action.keywords.some((kw) => kw.includes(normalizedQuery))
    );

    const response: SearchResponseDTO = {
      patients: patients.map((item) => ({ ...item, id: Number(item.id) })),
      appointments: appointments.map((item) => ({
        ...item,
        id: Number(item.id),
        patient_id: Number(item.patient_id),
      })),
      files: files.map((item) => ({
        ...item,
        id: Number(item.id),
        patient_id: Number(item.patient_id),
      })),
      guides: guides.map((item) => ({ ...item, id: Number(item.id) })),
      actions,
    };

    res.json(response);
  } catch {
    res.status(500).json({ error: 'Error al ejecutar la búsqueda global.' });
  }
});

export default router;
