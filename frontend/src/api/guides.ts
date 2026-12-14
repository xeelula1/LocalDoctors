import { apiDownload, apiRequest } from './client';
import type { DoctorGuideDTO } from '../types/api';

export async function listGuides(category?: string, signal?: AbortSignal): Promise<DoctorGuideDTO[]> {
  const params = new URLSearchParams();
  if (category && category.trim().length > 0 && category !== 'Todas') {
    params.set('category', category.trim());
  }
  const query = params.toString();
  const data = await apiRequest<{ guides: DoctorGuideDTO[] }>(
    `/api/guides${query ? `?${query}` : ''}`,
    { signal },
  );
  return data.guides;
}

export async function uploadGuide(params: {
  file: File;
  title?: string;
  category?: string;
  fileDate?: string;
}): Promise<DoctorGuideDTO> {
  const formData = new FormData();
  formData.append('file', params.file);
  if (params.title && params.title.trim().length > 0) {
    formData.append('title', params.title.trim());
  }
  if (params.category && params.category.trim().length > 0) {
    formData.append('category', params.category.trim());
  }
  if (params.fileDate && params.fileDate.trim().length > 0) {
    formData.append('file_date', params.fileDate.trim());
  }

  const data = await apiRequest<{ guide: DoctorGuideDTO }>('/api/guides', {
    method: 'POST',
    body: formData,
  });
  return data.guide;
}

export async function downloadGuide(guideId: number, fallbackName: string): Promise<string> {
  return apiDownload(`/api/guides/${guideId}/download`, fallbackName);
}

export async function deleteGuide(guideId: number): Promise<boolean> {
  const data = await apiRequest<{ deleted: boolean }>(`/api/guides/${guideId}`, {
    method: 'DELETE',
  });
  return data.deleted;
}
