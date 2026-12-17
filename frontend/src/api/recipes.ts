import { apiDownload, apiFetchBlob, apiRequest } from './client';
import type {
  CreatePatientRecipeInput,
  PatientRecipeDTO,
  RecipeMargins,
  RecipeTemplateDTO,
} from '../types/api';

export async function listRecipeTemplates(signal?: AbortSignal): Promise<RecipeTemplateDTO[]> {
  const data = await apiRequest<{ templates: RecipeTemplateDTO[] }>('/api/recipe-templates', {
    signal,
  });
  return data.templates;
}

export async function uploadRecipeTemplate(params: {
  file: File;
  name?: string;
  margins?: Partial<RecipeMargins>;
  activate?: boolean;
}): Promise<RecipeTemplateDTO> {
  const formData = new FormData();
  formData.append('file', params.file);
  if (params.name && params.name.trim().length > 0) {
    formData.append('name', params.name.trim());
  }
  if (params.margins) {
    formData.append('margins', JSON.stringify(params.margins));
  }
  if (params.activate !== undefined) {
    formData.append('activate', params.activate ? 'true' : 'false');
  }

  const data = await apiRequest<{ template: RecipeTemplateDTO }>('/api/recipe-templates', {
    method: 'POST',
    body: formData,
  });
  return data.template;
}

export async function updateRecipeTemplate(
  templateId: number,
  payload: {
    name?: string;
    is_active?: boolean;
    margins?: RecipeMargins;
  },
): Promise<RecipeTemplateDTO> {
  const data = await apiRequest<{ template: RecipeTemplateDTO }>(
    `/api/recipe-templates/${templateId}`,
    {
      method: 'PATCH',
      body: payload,
    },
  );
  return data.template;
}

export async function fetchRecipeTemplateFileBlob(
  templateId: number,
  inline = true,
  signal?: AbortSignal,
): Promise<{ blob: Blob; filename: string; contentType: string }> {
  const query = inline ? '?inline=1' : '';
  return apiFetchBlob(
    `/api/recipe-templates/${templateId}/file${query}`,
    `plantilla-recipe-${templateId}.pdf`,
    signal,
  );
}

export async function downloadRecipeTemplateFile(
  templateId: number,
  fallbackName: string,
): Promise<string> {
  return apiDownload(`/api/recipe-templates/${templateId}/file`, fallbackName);
}

export async function deleteRecipeTemplate(templateId: number): Promise<boolean> {
  const data = await apiRequest<{ deleted: boolean }>(`/api/recipe-templates/${templateId}`, {
    method: 'DELETE',
  });
  return data.deleted;
}

export async function listPatientRecipes(
  patientId: number,
  signal?: AbortSignal,
): Promise<PatientRecipeDTO[]> {
  const data = await apiRequest<{ recipes: PatientRecipeDTO[] }>(
    `/api/patients/${patientId}/recipes`,
    { signal },
  );
  return data.recipes;
}

export async function createPatientRecipe(
  patientId: number,
  payload: CreatePatientRecipeInput,
): Promise<PatientRecipeDTO> {
  const data = await apiRequest<{ recipe: PatientRecipeDTO }>(
    `/api/patients/${patientId}/recipes`,
    {
      method: 'POST',
      body: payload,
    },
  );
  return data.recipe;
}

export async function fetchPatientRecipeBlob(
  patientId: number,
  recipeId: number,
  inline = true,
  signal?: AbortSignal,
): Promise<{ blob: Blob; filename: string; contentType: string }> {
  const query = inline ? '?inline=1' : '';
  return apiFetchBlob(
    `/api/patients/${patientId}/recipes/${recipeId}/download${query}`,
    `recipe-${recipeId}.pdf`,
    signal,
  );
}

export async function downloadPatientRecipe(
  patientId: number,
  recipeId: number,
  fallbackName: string,
): Promise<string> {
  return apiDownload(
    `/api/patients/${patientId}/recipes/${recipeId}/download`,
    fallbackName,
  );
}
