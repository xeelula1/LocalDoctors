import { apiDownload, apiRequest } from './client';
import type { RestoreBackupResponseDTO } from '../types/api';

export async function exportBackupZip(): Promise<string> {
  return apiDownload('/api/backup/export', 'localdoctors-backup.zip');
}

export async function restoreBackupZip(
  file: File,
  password: string,
): Promise<RestoreBackupResponseDTO> {
  const formData = new FormData();
  formData.append('backup', file);
  formData.append('password', password);

  return apiRequest<RestoreBackupResponseDTO>('/api/backup/restore', {
    method: 'POST',
    body: formData,
    auth: false,
  });
}
