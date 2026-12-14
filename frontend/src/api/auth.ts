import { apiRequest } from './client';
import type {
  AuthResponseDTO,
  DoctorPublicDTO,
  LoginPayload,
  RecentSessionDTO,
  RegisterDoctorPayload,
} from '../types/api';

export async function registerDoctor(payload: RegisterDoctorPayload): Promise<AuthResponseDTO> {
  return apiRequest<AuthResponseDTO>('/api/auth/register', {
    method: 'POST',
    body: payload,
    auth: false,
  });
}

export async function loginDoctor(payload: LoginPayload): Promise<AuthResponseDTO> {
  return apiRequest<AuthResponseDTO>('/api/auth/login', {
    method: 'POST',
    body: payload,
    auth: false,
  });
}

export async function getRecentSessions(): Promise<RecentSessionDTO[]> {
  const data = await apiRequest<{ sessions: RecentSessionDTO[] }>('/api/auth/recent-sessions', {
    method: 'GET',
    auth: false,
  });
  return data.sessions;
}

export async function deleteRecentSession(doctorId: number): Promise<boolean> {
  const data = await apiRequest<{ deleted: boolean }>(`/api/auth/recent-sessions/${doctorId}`, {
    method: 'DELETE',
    auth: false,
  });
  return data.deleted;
}

export async function getCurrentDoctor(): Promise<DoctorPublicDTO> {
  const data = await apiRequest<{ doctor: DoctorPublicDTO }>('/api/auth/me', {
    method: 'GET',
    auth: true,
  });
  return data.doctor;
}
