import { useEffect, useState, type FormEvent } from 'react';
import { UserPlus, X } from 'lucide-react';
import { ApiError, createPatient, updatePatient } from '../api';
import type { PatientListItemDTO, PatientUpsertPayload } from '../types/api';
import { useToast } from './ToastProvider';

interface PatientFormModalProps {
  open: boolean;
  patient?: PatientListItemDTO | null;
  onClose: () => void;
  onSaved: (patient: PatientListItemDTO, isNew: boolean) => void;
}

interface PatientFormState {
  full_name: string;
  date_of_birth: string;
  gender: string;
  blood_type: string;
  allergies: string;
  email: string;
  phone: string;
  emergency_contact: string;
  emergency_phone: string;
  clinical_summary: string;
}

const BLOOD_TYPES = ['', 'O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];
const GENDERS = ['', 'Femenino', 'Masculino', 'Otro'];

function toInitialState(patient?: PatientListItemDTO | null): PatientFormState {
  return {
    full_name: patient?.full_name ?? '',
    date_of_birth: patient?.date_of_birth ?? '',
    gender: patient?.gender ?? '',
    blood_type: patient?.blood_type ?? '',
    allergies: patient?.allergies ?? '',
    email: patient?.email ?? '',
    phone: patient?.phone ?? '',
    emergency_contact: patient?.emergency_contact ?? '',
    emergency_phone: patient?.emergency_phone ?? '',
    clinical_summary: patient?.clinical_summary ?? '',
  };
}

export function PatientFormModal({
  open,
  patient,
  onClose,
  onSaved,
}: PatientFormModalProps) {
  const { showSuccess, showError } = useToast();
  const [form, setForm] = useState<PatientFormState>(() => toInitialState(patient));
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[] | undefined>>({});

  const isEdit = Boolean(patient);

  useEffect(() => {
    if (open) {
      setForm(toInitialState(patient));
      setErrorMsg(null);
      setFieldErrors({});
    }
  }, [open, patient]);

  if (!open) return null;

  const setField = (key: keyof PatientFormState, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFieldErrors({});

    const trimmedName = form.full_name.trim();
    if (trimmedName.length < 2) {
      setFieldErrors({ full_name: ['Ingresa al menos 2 caracteres para el nombre completo.'] });
      return;
    }

    // Regla crítica de API_CONTRACT: date_of_birth vacío -> null (nunca "")
    const payload: PatientUpsertPayload = {
      full_name: trimmedName,
      date_of_birth: form.date_of_birth.trim() ? form.date_of_birth.trim() : null,
      gender: form.gender.trim() ? form.gender.trim() : null,
      blood_type: form.blood_type.trim() ? form.blood_type.trim() : null,
      allergies: form.allergies.trim() ? form.allergies.trim() : null,
      email: form.email.trim() ? form.email.trim() : null,
      phone: form.phone.trim() ? form.phone.trim() : null,
      emergency_contact: form.emergency_contact.trim() ? form.emergency_contact.trim() : null,
      emergency_phone: form.emergency_phone.trim() ? form.emergency_phone.trim() : null,
      clinical_summary: form.clinical_summary.trim() ? form.clinical_summary.trim() : null,
    };

    setSubmitting(true);
    try {
      const saved = isEdit && patient
        ? await updatePatient(patient.id, payload)
        : await createPatient(payload);

      showSuccess(
        isEdit ? 'Ficha del paciente actualizada' : 'Paciente registrado',
        saved.full_name,
      );
      onSaved(saved, !isEdit);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
        if (err.details) setFieldErrors(err.details);
        showError('No se pudo guardar el paciente', err.message);
      } else {
        const msg = 'No se pudo guardar la ficha del paciente.';
        setErrorMsg(msg);
        showError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="patient-modal-title"
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-elevated"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <UserPlus className="h-5 w-5" />
            </div>
            <div>
              <h2 id="patient-modal-title" className="text-base font-semibold text-slate-900">
                {isEdit ? 'Editar ficha del paciente' : 'Nuevo paciente'}
              </h2>
              <p className="text-xs text-slate-500">
                Expediente clínico local sin cuenta de acceso para el paciente
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar ventana"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5">
          {errorMsg && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Nombre completo *
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={form.full_name}
                onChange={(e) => setField('full_name', e.target.value)}
                placeholder="Ej. Carlos Mendoza Ríos"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
              {fieldErrors.full_name?.[0] && (
                <p className="mt-1 text-xs text-rose-600">{fieldErrors.full_name[0]}</p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Fecha de nacimiento
              </label>
              <input
                type="date"
                value={form.date_of_birth}
                onChange={(e) => setField('date_of_birth', e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
              {fieldErrors.date_of_birth?.[0] && (
                <p className="mt-1 text-xs text-rose-600">{fieldErrors.date_of_birth[0]}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Género
                </label>
                <select
                  value={form.gender}
                  onChange={(e) => setField('gender', e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                >
                  {GENDERS.map((g) => (
                    <option key={g || 'empty'} value={g}>
                      {g || 'Sin especificar'}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Tipo de sangre
                </label>
                <select
                  value={form.blood_type}
                  onChange={(e) => setField('blood_type', e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                >
                  {BLOOD_TYPES.map((bt) => (
                    <option key={bt || 'empty'} value={bt}>
                      {bt || 'No registrado'}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Alergias conocidas
              </label>
              <input
                type="text"
                maxLength={500}
                value={form.allergies}
                onChange={(e) => setField('allergies', e.target.value)}
                placeholder="Ej. Penicilina, sulfas, látex (dejar vacío si no refiere)"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Teléfono
              </label>
              <input
                type="tel"
                maxLength={30}
                value={form.phone}
                onChange={(e) => setField('phone', e.target.value)}
                placeholder="555-123-4567"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Correo electrónico
              </label>
              <input
                type="email"
                maxLength={255}
                value={form.email}
                onChange={(e) => setField('email', e.target.value)}
                placeholder="paciente@ejemplo.local"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
              {fieldErrors.email?.[0] && (
                <p className="mt-1 text-xs text-rose-600">{fieldErrors.email[0]}</p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Contacto de emergencia
              </label>
              <input
                type="text"
                maxLength={120}
                value={form.emergency_contact}
                onChange={(e) => setField('emergency_contact', e.target.value)}
                placeholder="Nombre y parentesco"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Teléfono de emergencia
              </label>
              <input
                type="tel"
                maxLength={30}
                value={form.emergency_phone}
                onChange={(e) => setField('emergency_phone', e.target.value)}
                placeholder="555-765-4321"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <div className="sm:col-span-2">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Resumen clínico / diagnóstico y antecedentes
                </label>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {form.clinical_summary.length} / 10,000
                </span>
              </div>
              <textarea
                rows={4}
                maxLength={10000}
                value={form.clinical_summary}
                onChange={(e) => setField('clinical_summary', e.target.value)}
                placeholder="Antecedentes relevantes, diagnóstico, padecimientos crónicos, medicación habitual..."
                className="w-full resize-y rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
            </div>
          </div>

          <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-sky-700 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-sky-800 disabled:opacity-50"
            >
              {submitting
                ? 'Guardando...'
                : isEdit
                  ? 'Guardar cambios'
                  : 'Registrar paciente'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
