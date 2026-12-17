import { z } from 'zod';

const DOB_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const emailValidator = z.string().email();

function isValidCalendarDate(value: string): boolean {
  const match = DOB_REGEX.exec(value);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));

  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function optionalTrimmedString(maxLength: number, fieldLabel: string) {
  return z
    .string()
    .trim()
    .max(maxLength, `${fieldLabel} no puede exceder ${maxLength} caracteres.`)
    .nullable()
    .optional();
}

export const createPatientSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(2, 'El nombre completo debe tener al menos 2 caracteres.')
    .max(120, 'El nombre completo no puede exceder 120 caracteres.'),
  date_of_birth: z
    .string()
    .trim()
    .refine(isValidCalendarDate, {
      message: 'date_of_birth debe tener formato válido YYYY-MM-DD.',
    })
    .nullable()
    .optional(),
  gender: optionalTrimmedString(40, 'gender'),
  blood_type: optionalTrimmedString(10, 'blood_type'),
  allergies: optionalTrimmedString(500, 'allergies'),
  email: z
    .string()
    .trim()
    .max(255, 'email no puede exceder 255 caracteres.')
    .refine((val) => val === '' || emailValidator.safeParse(val).success, {
      message: 'Correo electrónico inválido.',
    })
    .nullable()
    .optional(),
  phone: optionalTrimmedString(30, 'phone'),
  emergency_contact: optionalTrimmedString(120, 'emergency_contact'),
  emergency_phone: optionalTrimmedString(30, 'emergency_phone'),
  clinical_summary: optionalTrimmedString(10_000, 'clinical_summary'),
});

export const updatePatientSchema = createPatientSchema.partial();

export type CreatePatientInput = z.infer<typeof createPatientSchema>;
export type UpdatePatientInput = z.infer<typeof updatePatientSchema>;
