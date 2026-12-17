import { z } from 'zod';

export interface RecipeMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
  fontSize: number;
}

export const DEFAULT_RECIPE_MARGINS: RecipeMargins = {
  top: 120,
  right: 48,
  bottom: 72,
  left: 48,
  fontSize: 11,
};

export const recipeMarginsSchema = z.object({
  top: z.coerce
    .number({ invalid_type_error: 'El margen superior debe ser numérico.' })
    .min(20, 'El margen superior mínimo es 20.')
    .max(500, 'El margen superior máximo es 500.')
    .default(DEFAULT_RECIPE_MARGINS.top),
  right: z.coerce
    .number({ invalid_type_error: 'El margen derecho debe ser numérico.' })
    .min(15, 'El margen derecho mínimo es 15.')
    .max(250, 'El margen derecho máximo es 250.')
    .default(DEFAULT_RECIPE_MARGINS.right),
  bottom: z.coerce
    .number({ invalid_type_error: 'El margen inferior debe ser numérico.' })
    .min(20, 'El margen inferior mínimo es 20.')
    .max(400, 'El margen inferior máximo es 400.')
    .default(DEFAULT_RECIPE_MARGINS.bottom),
  left: z.coerce
    .number({ invalid_type_error: 'El margen izquierdo debe ser numérico.' })
    .min(15, 'El margen izquierdo mínimo es 15.')
    .max(250, 'El margen izquierdo máximo es 250.')
    .default(DEFAULT_RECIPE_MARGINS.left),
  fontSize: z.coerce
    .number({ invalid_type_error: 'El tamaño de fuente debe ser numérico.' })
    .min(8, 'El tamaño de fuente mínimo es 8.')
    .max(20, 'El tamaño de fuente máximo es 20.')
    .default(DEFAULT_RECIPE_MARGINS.fontSize),
});

export const updateRecipeTemplateSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'El nombre de la plantilla es obligatorio.')
      .max(120, 'El nombre de la plantilla no puede superar 120 caracteres.')
      .optional(),
    is_active: z.boolean().optional(),
    margins: recipeMarginsSchema.optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.is_active !== undefined ||
      data.margins !== undefined,
    {
      message: 'Debe enviar al menos un campo para actualizar la plantilla.',
    }
  );

function isValidIsoDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export const createPatientRecipeSchema = z
  .object({
    appointment_id: z.number().int().positive().nullable().optional(),
    template_id: z.number().int().positive().nullable().optional(),
    recipe_text: z
      .string()
      .trim()
      .max(10_000, 'El texto del récipe no puede superar los 10,000 caracteres.')
      .optional(),
    medications_text: z
      .string()
      .trim()
      .max(10_000, 'El texto de medicamentos no puede superar los 10,000 caracteres.')
      .optional(),
    instructions_text: z
      .string()
      .trim()
      .max(10_000, 'El texto de indicaciones no puede superar los 10,000 caracteres.')
      .optional(),
    issue_date: z
      .string()
      .trim()
      .refine(isValidIsoDateOnly, {
        message: 'La fecha de emisión debe tener el formato YYYY-MM-DD.',
      })
      .optional(),
  })
  .refine(
    (data) =>
      Boolean(data.recipe_text && data.recipe_text.length > 0) ||
      Boolean(data.medications_text && data.medications_text.length > 0) ||
      Boolean(data.instructions_text && data.instructions_text.length > 0),
    {
      message: 'Debe ingresar medicamentos, indicaciones o el texto del récipe.',
    }
  );

export type UpdateRecipeTemplateInput = z.infer<typeof updateRecipeTemplateSchema>;
export type CreatePatientRecipeInput = z.infer<typeof createPatientRecipeSchema>;
