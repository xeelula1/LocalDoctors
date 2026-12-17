import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Save,
  Search,
} from 'lucide-react';
import { listAppointments, updateAppointment } from '../api';
import type {
  AppointmentDTO,
  AppointmentScope,
  AppointmentStatus,
} from '../types/api';
import {
  formatDateTime,
  getAppointmentStatusMeta,
  localDatetimeInputToIsoZ,
  toLocalDatetimeInputValue,
} from '../utils/format';
import { RecipeIssueModal } from '../components/RecipeIssueModal';
import {
  EmptyState,
  ErrorBanner,
  extractErrorMessage,
  ListSkeleton,
} from '../components/StateViews';
import { useToast } from '../components/ToastProvider';

interface AppointmentsPageProps {
  selectedAppointmentId: number | null;
  onSelectAppointmentId: (id: number | null) => void;
  onOpenNewAppointment: () => void;
  onOpenPatientRecord: (patientId: number) => void;
  onAppointmentUpdated?: () => void;
  refreshSignal: number;
}

const SCOPE_TABS: Array<{ id: AppointmentScope; label: string }> = [
  { id: 'pending', label: 'Pendientes' },
  { id: 'history', label: 'Historial' },
  { id: 'all', label: 'Todas' },
];

export function AppointmentsPage({
  selectedAppointmentId,
  onSelectAppointmentId,
  onOpenNewAppointment,
  onOpenPatientRecord,
  onAppointmentUpdated,
  refreshSignal,
}: AppointmentsPageProps) {
  const { showSuccess, showError } = useToast();

  const [scope, setScope] = useState<AppointmentScope>('pending');
  const [textFilter, setTextFilter] = useState('');
  const [appointments, setAppointments] = useState<AppointmentDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  // Estado del formulario de edición en el panel lateral derecho
  const [editStatus, setEditStatus] = useState<AppointmentStatus>('scheduled');
  const [editDateTime, setEditDateTime] = useState('');
  const [editDuration, setEditDuration] = useState<number>(30);
  const [editReason, setEditReason] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Modal automático de récipe al completar consulta
  const [recipeModalTarget, setRecipeModalTarget] = useState<{
    patientId: number;
    patientName: string;
    appointmentId: number;
    suggestedText: string | null;
  } | null>(null);

  const loadList = useCallback(
    async (currentScope: AppointmentScope, signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const list = await listAppointments(currentScope, undefined, signal);
        if (signal?.aborted) return;
        setAppointments(list);
        if (list.length > 0) {
          const exists = list.some((a) => a.id === selectedAppointmentId);
          if (!exists) {
            onSelectAppointmentId(list[0].id);
          }
        } else {
          onSelectAppointmentId(null);
        }
      } catch (err) {
        if (signal?.aborted) return;
        setError(err);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [onSelectAppointmentId, selectedAppointmentId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadList(scope, controller.signal);
    return () => controller.abort();
  }, [scope, refreshSignal, loadList]);

  const filteredAppointments = useMemo(() => {
    const term = textFilter.trim().toLowerCase();
    if (!term) return appointments;
    return appointments.filter(
      (apt) =>
        apt.patient_name.toLowerCase().includes(term) ||
        apt.reason.toLowerCase().includes(term) ||
        (apt.notes ?? '').toLowerCase().includes(term),
    );
  }, [appointments, textFilter]);

  const selectedAppointment = useMemo(
    () =>
      appointments.find((a) => a.id === selectedAppointmentId) ??
      filteredAppointments[0] ??
      null,
    [appointments, filteredAppointments, selectedAppointmentId],
  );

  useEffect(() => {
    if (!selectedAppointment) return;
    setEditStatus(selectedAppointment.status);
    setEditDateTime(toLocalDatetimeInputValue(selectedAppointment.date_time));
    setEditDuration(selectedAppointment.duration_minutes);
    setEditReason(selectedAppointment.reason);
    setEditNotes(selectedAppointment.notes ?? '');
  }, [selectedAppointment]);

  const isDirty = selectedAppointment
    ? editStatus !== selectedAppointment.status ||
      editDateTime !== toLocalDatetimeInputValue(selectedAppointment.date_time) ||
      editDuration !== selectedAppointment.duration_minutes ||
      editReason.trim() !== selectedAppointment.reason ||
      editNotes !== (selectedAppointment.notes ?? '')
    : false;

  const handleSaveChanges = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedAppointment) return;

    if (editReason.trim().length < 2) {
      showError('Motivo inválido', 'Ingresa al menos 2 caracteres para el motivo.');
      return;
    }

    let isoDateTime: string;
    try {
      isoDateTime = localDatetimeInputToIsoZ(editDateTime);
    } catch {
      showError('Fecha inválida', 'Selecciona una fecha y hora válidas.');
      return;
    }

    const previousStatus = selectedAppointment.status;
    setSaving(true);
    try {
      const updated = await updateAppointment(selectedAppointment.id, {
        status: editStatus,
        date_time: isoDateTime,
        duration_minutes: editDuration,
        reason: editReason.trim(),
        notes: editNotes.trim() ? editNotes : null,
      });

      showSuccess('Consulta actualizada', `${updated.patient_name} · ${getAppointmentStatusMeta(updated.status).label}`);
      onAppointmentUpdated?.();
      await loadList(scope);

      if (previousStatus !== 'completed' && updated.status === 'completed') {
        setRecipeModalTarget({
          patientId: updated.patient_id,
          patientName: updated.patient_name,
          appointmentId: updated.id,
          suggestedText: updated.notes,
        });
      }
    } catch (err) {
      showError('No se pudo guardar la consulta', extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleMarkCompletedQuick = async () => {
    if (!selectedAppointment) return;
    const previousStatus = selectedAppointment.status;
    setSaving(true);
    try {
      const updated = await updateAppointment(selectedAppointment.id, {
        status: 'completed',
        notes: editNotes.trim() ? editNotes : null,
      });
      setEditStatus('completed');
      showSuccess(
        'Consulta marcada como completada',
        'Puedes seguir editando las notas médicas en el historial cuando lo necesites.',
      );
      onAppointmentUpdated?.();
      await loadList(scope);

      if (previousStatus !== 'completed' && updated.status === 'completed') {
        setRecipeModalTarget({
          patientId: updated.patient_id,
          patientName: updated.patient_name,
          appointmentId: updated.id,
          suggestedText: updated.notes,
        });
      }
    } catch (err) {
      showError('No se pudo completar la consulta', extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Cabecera y filtros */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {SCOPE_TABS.map((tab) => {
              const active = scope === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScope(tab.id)}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition sm:text-sm ${
                    active
                      ? 'bg-white text-sky-800 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={textFilter}
              onChange={(e) => setTextFilter(e.target.value)}
              placeholder="Filtrar por paciente, motivo o nota..."
              className="w-56 rounded-xl border border-slate-300 bg-slate-50 py-1.5 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-sky-600 focus:bg-white sm:w-64 sm:text-sm"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenNewAppointment}
          className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-700 sm:text-sm"
        >
          <CalendarPlus className="h-4 w-4" />
          Nueva Cita
        </button>
      </div>

      {/* Contenido principal */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Lista de citas */}
        <section className="lg:col-span-5">
          {loading ? (
            <ListSkeleton rows={5} />
          ) : error ? (
            <ErrorBanner error={error} onRetry={() => void loadList(scope)} />
          ) : filteredAppointments.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="h-6 w-6" />}
              title={
                scope === 'pending'
                  ? 'No hay consultas pendientes'
                  : scope === 'history'
                    ? 'Sin consultas en el historial'
                    : 'Aún no hay consultas registradas'
              }
              description={
                textFilter.trim()
                  ? 'Ninguna consulta coincide con el texto ingresado.'
                  : 'Agenda una nueva consulta para organizar tu jornada clínica y registrar notas.'
              }
              action={
                <button
                  type="button"
                  onClick={onOpenNewAppointment}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  <CalendarPlus className="h-4 w-4" />
                  Agendar consulta
                </button>
              }
            />
          ) : (
            <div className="max-h-[calc(100vh-230px)] space-y-2.5 overflow-y-auto pr-1">
              {filteredAppointments.map((apt) => {
                const statusMeta = getAppointmentStatusMeta(apt.status);
                const selected = selectedAppointment?.id === apt.id;
                return (
                  <button
                    key={apt.id}
                    type="button"
                    onClick={() => onSelectAppointmentId(apt.id)}
                    className={`w-full rounded-2xl border p-4 text-left transition ${
                      selected
                        ? 'border-sky-500 bg-sky-50/70 ring-1 ring-sky-200'
                        : 'border-slate-200 bg-white hover:border-sky-300 hover:bg-slate-50/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-slate-900">{apt.patient_name}</p>
                      <span
                        className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}
                      >
                        {statusMeta.label}
                      </span>
                    </div>

                    <p className="mt-1 text-sm font-medium text-slate-700">{apt.reason}</p>

                    <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-sky-700" />
                        {formatDateTime(apt.date_time)}
                      </span>
                      <span>· {apt.duration_minutes} min</span>
                    </div>

                    {apt.notes && (
                      <p className="mt-2 line-clamp-2 rounded-lg bg-slate-100/80 px-2.5 py-1.5 text-xs text-slate-600">
                        {apt.notes}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Panel de detalle y notas editables del doctor */}
        <section className="lg:col-span-7">
          {!selectedAppointment ? (
            <EmptyState
              icon={<FileText className="h-6 w-6" />}
              title="Selecciona una consulta"
              description="Aquí podrás actualizar el estado de la cita y redactar o modificar las notas clínicas del doctor."
            />
          ) : (
            <form
              onSubmit={handleSaveChanges}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-900">
                      {selectedAppointment.patient_name}
                    </h2>
                    {selectedAppointment.patient_blood_type && (
                      <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800">
                        {selectedAppointment.patient_blood_type}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenPatientRecord(selectedAppointment.patient_id)}
                    className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-800"
                  >
                    Ver ficha y expediente del paciente
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                </div>

                {selectedAppointment.status !== 'completed' &&
                  selectedAppointment.status !== 'cancelled' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleMarkCompletedQuick()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Marcar completada
                    </button>
                  )}
              </div>

              {selectedAppointment.patient_allergies && (
                <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                  Alergias registradas: {selectedAppointment.patient_allergies}
                </div>
              )}

              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Estado de la cita
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as AppointmentStatus)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                  >
                    <option value="scheduled">Programada</option>
                    <option value="confirmed">Confirmada</option>
                    <option value="in_progress">En curso</option>
                    <option value="completed">Completada</option>
                    <option value="cancelled">Cancelada</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Fecha y hora
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={editDateTime}
                    onChange={(e) => setEditDateTime(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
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
                    value={editDuration}
                    onChange={(e) => setEditDuration(Number(e.target.value) || 30)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                  />
                </div>
              </div>

              <div className="mt-4">
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Motivo de la consulta
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={300}
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                />
              </div>

              {/* Panel amplio de notas médicas del doctor */}
              <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                    <FileText className="h-4 w-4 text-sky-700" />
                    Notas médicas del doctor
                  </label>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    Editable antes, durante y después de completar · {editNotes.length} / 10,000
                  </span>
                </div>
                <textarea
                  rows={10}
                  maxLength={10000}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Escribe evolución, exploración física, diagnóstico, tratamiento e indicaciones de seguimiento..."
                  className="min-h-[230px] w-full resize-y rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm leading-relaxed text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                />
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                <span className="text-xs text-slate-500">
                  {selectedAppointment.updated_at
                    ? `Última actualización: ${formatDateTime(selectedAppointment.updated_at)}`
                    : `Creada: ${formatDateTime(selectedAppointment.created_at)}`}
                </span>
                <button
                  type="submit"
                  disabled={saving || !isDirty}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {saving ? 'Guardando cambios...' : 'Guardar cambios'}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
      <RecipeIssueModal
        open={recipeModalTarget !== null}
        patientId={recipeModalTarget?.patientId ?? null}
        patientName={recipeModalTarget?.patientName ?? ''}
        appointmentId={recipeModalTarget?.appointmentId ?? null}
        suggestedText={recipeModalTarget?.suggestedText ?? null}
        onClose={() => setRecipeModalTarget(null)}
        onIssued={() => onAppointmentUpdated?.()}
      />
    </div>
  );
}
