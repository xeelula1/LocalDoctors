import { z } from 'zod';

const USERNAME_REGEX = /^[a-zA-Z0-9._-]+$/;

export const registerDoctorSchema = z.object({
  first_name: z
    .string()
    .trim()
    .min(2, 'El nombre debe tener al menos 2 caracteres.')
    .max(80, 'El nombre no puede superar los 80 caracteres.'),
  last_name: z
    .string()
    .trim()
    .min(2, 'El apellido debe tener al menos 2 caracteres.')
    .max(80, 'El apellido no puede superar los 80 caracteres.'),
  role_title: z
    .string()
    .trim()
    .min(2, 'La especialidad o cargo debe tener al menos 2 caracteres.')
    .max(80, 'La especialidad o cargo no puede superar los 80 caracteres.'),
  email: z
    .string()
    .trim()
    .email('El correo electrónico no tiene un formato válido.')
    .transform((value) => value.toLowerCase()),
  username: z
    .string()
    .trim()
    .min(3, 'El usuario debe tener al menos 3 caracteres.')
    .max(40, 'El usuario no puede superar los 40 caracteres.')
    .regex(
      USERNAME_REGEX,
      'El usuario solo puede contener letras, números, puntos, guiones y guiones bajos.'
    ),
  password: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres.')
    .max(128, 'La contraseña no puede superar los 128 caracteres.'),
});

export const loginDoctorSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, 'Debes ingresar tu usuario o correo electrónico.'),
  password: z.string().min(1, 'Debes ingresar tu contraseña.'),
});

export type RegisterDoctorInput = z.infer<typeof registerDoctorSchema>;
export type LoginDoctorInput = z.infer<typeof loginDoctorSchema>;
