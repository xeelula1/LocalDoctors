import { z } from 'zod';

export const appointmentStatusEnum = z.enum([
  'scheduled',
  'confirmed',
  'in_progress',
  'completed',
  'cancelled',
]);

const ISO_DATETIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})?$/;

function isValidIsoDateTime(value: string): boolean {
  const match = ISO_DATETIME_REGEX.exec(value);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] !== undefined ? Number(match[6]) : 0;

  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) {
    return false;
  }

  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > maxDay) {
    return false;
  }

  return !Number.isNaN(Date.parse(value));
}

const isoDateTimeSchema = z
  .string()
  .trim()
  .min(1, 'La fecha y hora son obligatorias.')
  .refine(isValidIsoDateTime, {
    message: 'La fecha y hora deben ser un datetime ISO válido.',
  });

export const createAppointmentSchema = z.object({
  patient_id: z.number().int().positive('El ID de paciente debe ser un entero positivo.'),
  date_time: isoDateTimeSchema,
  duration_minutes: z.number().int().min(5).max(480).default(30),
  reason: z.string().trim().min(2).max(300),
  notes: z
    .string()
    .trim()
    .max(10_000, 'Las notas no pueden exceder 10000 caracteres.')
    .nullable()
    .optional(),
  status: z.enum(['scheduled', 'confirmed']).default('scheduled'),
});

export const updateAppointmentSchema = z.object({
  date_time: isoDateTimeSchema.optional(),
  duration_minutes: z.number().int().min(5).max(480).optional(),
  status: appointmentStatusEnum.optional(),
  reason: z.string().trim().min(2).max(300).optional(),
  notes: z
    .string()
    .trim()
    .max(10_000, 'Las notas no pueden exceder 10000 caracteres.')
    .nullable()
    .optional(),
});

export type AppointmentStatus = z.infer<typeof appointmentStatusEnum>;
export type CreateAppointmentInput = z.infer<typeof createAppointmentSchema>;
export type UpdateAppointmentInput = z.infer<typeof updateAppointmentSchema>;
