import { apiRequest } from './client';
import type { AppointmentReminderDTO } from '../types/api';

export async function listReminders(signal?: AbortSignal): Promise<AppointmentReminderDTO[]> {
  const data = await apiRequest<{ reminders: AppointmentReminderDTO[] }>('/api/reminders', {
    signal,
  });
  return data.reminders;
}

export async function dismissReminder(appointmentId: number): Promise<boolean> {
  const data = await apiRequest<{ dismissed: boolean }>(
    `/api/reminders/${appointmentId}/dismiss`,
    {
      method: 'POST',
    },
  );
  return data.dismissed;
}
