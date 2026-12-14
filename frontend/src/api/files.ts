import { apiDownload, apiRequest } from './client';
import type { PatientFileDTO } from '../types/api';

export async function listPatientFiles(
  patientId: number,
  signal?: AbortSignal,
): Promise<PatientFileDTO[]> {
  const data = await apiRequest<{ files: PatientFileDTO[] }>(
    `/api/patients/${patientId}/files`,
    { signal },
  );
  return data.files;
}

export async function uploadPatientFile(
  patientId: number,
  file: File,
  fileDate?: string,
): Promise<PatientFileDTO> {
  const formData = new FormData();
  formData.append('file', file);
  if (fileDate && fileDate.trim().length > 0) {
    formData.append('file_date', fileDate.trim());
  }

  const data = await apiRequest<{ file: PatientFileDTO }>(`/api/patients/${patientId}/files`, {
    method: 'POST',
    body: formData,
  });
  return data.file;
}

export async function downloadPatientFile(
  patientId: number,
  fileId: number,
  fallbackName: string,
): Promise<string> {
  return apiDownload(`/api/patients/${patientId}/files/${fileId}/download`, fallbackName);
}

export async function exportPatientFilesZip(patientId: number): Promise<string> {
  return apiDownload(
    `/api/patients/${patientId}/files/export-zip`,
    `expediente-paciente-${patientId}.zip`,
  );
}

export async function deletePatientFile(patientId: number, fileId: number): Promise<boolean> {
  const data = await apiRequest<{ deleted: boolean }>(
    `/api/patients/${patientId}/files/${fileId}`,
    {
      method: 'DELETE',
    },
  );
  return data.deleted;
}
