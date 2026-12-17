import { apiDownload, apiRequest } from './client';
import type {
  PatientDetailDTO,
  PatientListItemDTO,
  PatientUpsertPayload,
} from '../types/api';

export async function listPatients(q?: string, signal?: AbortSignal): Promise<PatientListItemDTO[]> {
  const params = new URLSearchParams();
  if (q && q.trim().length > 0) {
    params.set('q', q.trim());
  }
  const query = params.toString();
  const data = await apiRequest<{ patients: PatientListItemDTO[] }>(
    `/api/patients${query ? `?${query}` : ''}`,
    { signal },
  );
  return data.patients;
}

export async function getPatientDetail(
  patientId: number,
  signal?: AbortSignal,
): Promise<PatientDetailDTO> {
  return apiRequest<PatientDetailDTO>(`/api/patients/${patientId}`, { signal });
}

export async function createPatient(payload: PatientUpsertPayload): Promise<PatientListItemDTO> {
  const data = await apiRequest<{ patient: PatientListItemDTO }>('/api/patients', {
    method: 'POST',
    body: payload,
  });
  return data.patient;
}

export async function updatePatient(
  patientId: number,
  payload: Partial<PatientUpsertPayload>,
): Promise<PatientListItemDTO> {
  const data = await apiRequest<{ patient: PatientListItemDTO }>(`/api/patients/${patientId}`, {
    method: 'PATCH',
    body: payload,
  });
  return data.patient;
}

export async function deletePatient(patientId: number): Promise<boolean> {
  const data = await apiRequest<{ deleted: boolean }>(`/api/patients/${patientId}`, {
    method: 'DELETE',
  });
  return data.deleted;
}

export async function downloadPatientDiagnosis(
  patientId: number,
  format: 'pdf' | 'txt' = 'pdf',
): Promise<string> {
  return apiDownload(
    `/api/patients/${patientId}/diagnosis/download?format=${format}`,
    `diagnostico-paciente-${patientId}.${format}`,
  );
}
