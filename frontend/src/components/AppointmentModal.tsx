import { useEffect, useState, type FormEvent } from 'react';
import { CalendarPlus, FileText, X } from 'lucide-react';
import { ApiError, createAppointment, listPatients } from '../api';
import type { AppointmentDTO, PatientListItemDTO } from '../types/api';
import { localDatetimeInputToIsoZ, toLocalDatetimeInputValue } from '../utils/format';
import { useToast } from './ToastProvider';

interface AppointmentModalProps {
  open: boolean;
  defaultPatientId?: number | null;
  patientsHint?: PatientListItemDTO[];
  onClose: () => void;
  onCreated: (appointment: AppointmentDTO) => void;
  onRequestNewPatient?: () => void;
}

export function AppointmentModal({
  open,
  defaultPatientId,
  patientsHint,
  onClose,
  onCreated,
  onRequestNewPatient,
}: AppointmentModalProps) {
  const { showSuccess, showError } = useToast();
  const [patients, setPatients] = useState<PatientListItemDTO[]>(patientsHint ?? []);
  const [loadingPatients, setLoadingPatients] = useState(false);

  const [patientId, setPatientId] = useState<string>('');
  const [dateTimeLocal, setDateTimeLocal] = useState<string>(() => toLocalDatetimeInputValue());
  const [durationMinutes, setDurationMinutes] = useState<number>(30);
  const [status, setStatus] = useState<'scheduled' | 'confirmed'>('scheduled');
  const [reason, setReason] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setDateTimeLocal(toLocalDatetimeInputValue());
    setDurationMinutes(30);
    setStatus('scheduled');
    setReason('');
    setNotes('');

    let active = true;
    const loadPatients = async () => {
      setLoadingPatients(true);
      try {
        const list = await listPatients();
        if (!active) return;
        setPatients(list);
        if (defaultPatientId && list.some((p) => p.id === defaultPatientId)) {
          setPatientId(String(defaultPatientId));
        } else if (list.length > 0) {
          setPatientId(String(list[0].id));
        } else {
          setPatientId('');
        }
      } catch (err) {
        if (!active) return;
        if (patientsHint && patientsHint.length > 0) {
          setPatients(patientsHint);
        } else {
          setErrorMsg(
            err instanceof ApiError ? err.message : 'No se pudo cargar la lista de pacientes.',
          );
        }
      } finally {
        if (active) setLoadingPatients(false);
      }
    };

    void loadPatients();
    return () => {
      active = false;
    };
  }, [open, defaultPatientId, patientsHint]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsedPatientId = Number(patientId);
    if (!Number.isInteger(parsedPatientId) || parsedPatientId <= 0) {
      setErrorMsg('Selecciona un paciente válido para agendar la consulta.');
      return;
    }

    if (reason.trim().length < 2) {
      setErrorMsg('Escribe el motivo de la consulta (mínimo 2 caracteres).');
      return;
    }

    let isoDateTime: string;
    try {
      isoDateTime = localDatetimeInputToIsoZ(dateTimeLocal);
    } catch {
      setErrorMsg('Selecciona una fecha y hora válidas.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createAppointment({
        patient_id: parsedPatientId,
        date_time: isoDateTime,
        duration_minutes: durationMinutes,
        status,
        reason: reason.trim(),
        notes: notes.trim() ? notes.trim() : null,
      });

      showSuccess('Consulta agendada', `${created.patient_name} — ${created.reason}`);
      onCreated(created);
      onClose();
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : 'No se pudo agendar la consulta.';
      setErrorMsg(message);
      showError('Error al agendar consulta', message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="appointment-modal-title"
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-elevated"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <CalendarPlus className="h-5 w-5" />
            </div>
            <div>
              <h2 id="appointment-modal-title" className="text-base font-semibold text-slate-900">
                Nueva consulta médica
              </h2>
              <p className="text-xs text-slate-500">
                Programa fecha, duración, motivo y notas clínicas del doctor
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

          {!loadingPatients && patients.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
              <p className="font-semibold">Aún no tienes pacientes registrados.</p>
              <p className="mt-1 text-xs text-amber-800">
                Registra primero un paciente para poder asignarle una consulta.
              </p>
              {onRequestNewPatient && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRequestNewPatient();
                  }}
                  className="mt-3 rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800"
                >
                  Registrar primer paciente
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-6">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Paciente *
                  </label>
                  <select
                    required
                    disabled={loadingPatients}
                    value={patientId}
                    onChange={(e) => setPatientId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                  >
                    {loadingPatients && <option value="">Cargando pacientes...</option>}
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                        {p.blood_type ? ` (${p.blood_type})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                      Fecha y hora *
                    </label>
                    <input
                      type="datetime-local"
                      required
                      value={dateTimeLocal}
                      onChange={(e) => setDateTimeLocal(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                      Duración (min)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={480}
                      step={5}
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(Number(e.target.value) || 30)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Estado inicial
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'scheduled' | 'confirmed')}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                  >
                    <option value="scheduled">Programada</option>
                    <option value="confirmed">Confirmada</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Motivo de la consulta *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={300}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Ej. Revisión de laboratorios y control de presión"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                  />
                </div>
              </div>

              {/* Panel amplio de notas del doctor */}
              <div className="flex flex-col rounded-2xl border border-slate-200 bg-slate-50/70 p-4 lg:col-span-6">
                <div className="mb-2 flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-700">
                    <FileText className="h-4 w-4 text-sky-700" />
                    Notas clínicas del doctor
                  </label>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {notes.length} / 10,000 caracteres
                  </span>
                </div>
                <textarea
                  rows={10}
                  maxLength={10000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Indicaciones previas, síntomas referidos, estudios solicitados o plan terapéutico. Podrás editarlas libremente antes y después de completar la consulta."
                  className="min-h-[220px] flex-1 resize-y rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-sm leading-relaxed text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                />
              </div>
            </div>
          )}

          <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            {patients.length > 0 && (
              <button
                type="submit"
                disabled={submitting || loadingPatients}
                className="rounded-xl bg-teal-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
              >
                {submitting ? 'Agendando...' : 'Agendar consulta'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
