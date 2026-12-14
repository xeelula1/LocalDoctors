import { apiRequest } from './client';
import type { SearchResponseDTO } from '../types/api';

export async function globalSearch(q: string, signal?: AbortSignal): Promise<SearchResponseDTO> {
  const params = new URLSearchParams();
  if (q.trim().length > 0) {
    params.set('q', q.trim());
  }
  const query = params.toString();
  return apiRequest<SearchResponseDTO>(`/api/search${query ? `?${query}` : ''}`, { signal });
}
