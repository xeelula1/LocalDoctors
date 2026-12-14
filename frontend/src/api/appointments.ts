import { apiRequest } from './client';
import type {
  AppointmentDTO,
  AppointmentScope,
  CreateAppointmentPayload,
  UpdateAppointmentPayload,
} from '../types/api';

export async function listAppointments(
  scope: AppointmentScope = 'all',
  patientId?: number,
  signal?: AbortSignal,
): Promise<AppointmentDTO[]> {
  const params = new URLSearchParams();
  params.set('scope', scope);
  if (patientId !== undefined) {
    params.set('patientId', String(patientId));
  }
  const data = await apiRequest<{ appointments: AppointmentDTO[] }>(
    `/api/appointments?${params.toString()}`,
    { signal },
  );
  return data.appointments;
}

export async function createAppointment(
  payload: CreateAppointmentPayload,
): Promise<AppointmentDTO> {
  const data = await apiRequest<{ appointment: AppointmentDTO }>('/api/appointments', {
    method: 'POST',
    body: payload,
  });
  return data.appointment;
}

export async function updateAppointment(
  appointmentId: number,
  payload: UpdateAppointmentPayload,
): Promise<AppointmentDTO> {
  const data = await apiRequest<{ appointment: AppointmentDTO }>(
    `/api/appointments/${appointmentId}`,
    {
      method: 'PATCH',
      body: payload,
    },
  );
  return data.appointment;
}
