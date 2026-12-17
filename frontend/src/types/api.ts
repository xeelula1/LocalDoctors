export interface ApiErrorPayload {
  error: string;
  code?: string;
  details?: Record<string, string[] | undefined>;
}

export interface DoctorPublicDTO {
  id: number;
  first_name: string;
  last_name: string;
  name: string;
  role_title: string;
  email: string;
  username: string;
  created_at: string;
}

export interface RecentSessionDTO {
  doctor_id: number;
  identifier: string;
  display_name: string;
  role_title: string;
  last_login_at: string;
}

export interface AuthResponseDTO {
  token: string;
  doctor: DoctorPublicDTO;
}

export interface RegisterDoctorPayload {
  first_name: string;
  last_name: string;
  role_title: string;
  email: string;
  username: string;
  password: string;
}

export interface LoginPayload {
  identifier: string;
  password: string;
}

export interface PatientListItemDTO {
  id: number;
  full_name: string;
  date_of_birth: string | null;
  gender: string | null;
  blood_type: string | null;
  allergies: string | null;
  email: string | null;
  phone: string | null;
  emergency_contact: string | null;
  emergency_phone: string | null;
  clinical_summary: string | null;
  created_at: string;
  last_appointment_at: string | null;
  last_appointment_reason: string | null;
  next_appointment_at: string | null;
  appointments_count: number;
  files_count: number;
}

export interface PatientUpsertPayload {
  full_name: string;
  date_of_birth?: string | null;
  gender?: string | null;
  blood_type?: string | null;
  allergies?: string | null;
  email?: string | null;
  phone?: string | null;
  emergency_contact?: string | null;
  emergency_phone?: string | null;
  clinical_summary?: string | null;
}

export type AppointmentStatus =
  | 'scheduled'
  | 'confirmed'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export interface PatientDetailAppointmentDTO {
  id: number;
  patient_id: number;
  doctor_id: number;
  date_time: string;
  duration_minutes: number;
  status: AppointmentStatus;
  reason: string;
  notes: string | null;
  reminder_dismissed: boolean;
  created_at: string;
  updated_at: string | null;
}

export interface PatientDetailFileDTO {
  id: number;
  patient_id: number;
  doctor_id: number;
  original_name: string;
  stored_name: string;
  relative_path: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  file_date: string;
  created_at: string;
}

export interface PatientDetailDTO {
  patient: PatientListItemDTO;
  appointments: PatientDetailAppointmentDTO[];
  files: PatientDetailFileDTO[];
}

export interface AppointmentDTO {
  id: number;
  patient_id: number;
  patient_name: string;
  patient_blood_type: string | null;
  patient_allergies: string | null;
  doctor_id: number;
  date_time: string;
  duration_minutes: number;
  status: AppointmentStatus;
  reason: string;
  notes: string | null;
  reminder_dismissed: number;
  created_at: string;
  updated_at: string | null;
}

export type AppointmentScope = 'pending' | 'history' | 'all';

export interface CreateAppointmentPayload {
  patient_id: number;
  date_time: string;
  duration_minutes?: number;
  reason: string;
  notes?: string | null;
  status?: 'scheduled' | 'confirmed';
}

export interface UpdateAppointmentPayload {
  date_time?: string;
  duration_minutes?: number;
  status?: AppointmentStatus;
  reason?: string;
  notes?: string | null;
}

export interface AppointmentReminderDTO {
  appointment_id: number;
  patient_id: number;
  patient_name: string;
  date_time: string;
  reason: string;
  hours_remaining: number;
  day_label: 'Hoy' | 'Mañana';
  message: string;
}

export interface PatientFileDTO {
  id: number;
  patient_id: number;
  original_name: string;
  stored_name: string;
  relative_path: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  file_date: string;
  created_at: string;
}

export interface DoctorGuideDTO {
  id: number;
  title: string;
  category: string;
  original_name: string;
  stored_name: string;
  relative_path: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  file_date: string;
  created_at: string;
}

export interface SearchActionItem {
  id: string;
  label: string;
  description: string;
  route: string;
  keywords: string[];
}

export interface SearchResponseDTO {
  patients: Array<{
    id: number;
    full_name: string;
    email: string | null;
    phone: string | null;
    blood_type: string | null;
    allergies: string | null;
  }>;
  appointments: Array<{
    id: number;
    patient_id: number;
    patient_name: string;
    date_time: string;
    status: string;
    reason: string;
    notes: string | null;
  }>;
  files: Array<{
    id: number;
    patient_id: number;
    patient_name: string;
    original_name: string;
    stored_name: string;
    relative_path: string;
    extension: string;
    file_date: string;
  }>;
  guides: Array<{
    id: number;
    title: string;
    category: string;
    original_name: string;
    stored_name: string;
    relative_path: string;
    extension: string;
    file_date: string;
  }>;
  actions: SearchActionItem[];
}

export interface RecipeMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
  fontSize: number;
}

export interface RecipeTemplateDTO {
  id: number;
  doctor_id: number;
  name: string;
  file_type: 'pdf' | 'docx';
  original_name: string;
  relative_path: string;
  margins: RecipeMargins;
  is_active: boolean;
  created_at: string;
}

export interface PatientRecipeDTO {
  id: number;
  doctor_id: number;
  patient_id: number;
  appointment_id: number | null;
  template_id: number | null;
  patient_name: string;
  recipe_text: string;
  issue_date?: string;
  file_type: 'pdf' | 'docx';
  original_name: string;
  relative_path: string;
  created_at: string;
}

export interface CreatePatientRecipePayload {
  appointment_id?: number | null;
  template_id?: number | null;
  medications_text?: string;
  instructions_text?: string;
  recipe_text?: string;
  issue_date?: string;
}

export type CreatePatientRecipeInput = CreatePatientRecipePayload;

export interface RestoreBackupSummary {
  patients_restored: number;
  appointments_restored: number;
  recipe_templates_restored: number;
  patient_recipes_restored: number;
  patient_files_restored: number;
  doctor_guides_restored: number;
}

export interface RestoreBackupResponseDTO {
  token: string;
  doctor: DoctorPublicDTO;
  summary: RestoreBackupSummary;
}
