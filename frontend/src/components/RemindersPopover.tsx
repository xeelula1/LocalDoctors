import { useEffect, useRef } from 'react';
import { Bell, Check, Clock, X } from 'lucide-react';
import type { AppointmentReminderDTO } from '../types/api';
import { formatDateTime } from '../utils/format';

interface RemindersPopoverProps {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  reminders: AppointmentReminderDTO[];
  loading: boolean;
  error: string | null;
  dismissingId: number | null;
  onDismiss: (appointmentId: number) => void;
  onSelectPatient: (patientId: number) => void;
  onRefresh: () => void;
}

export function RemindersPopover({
  open,
  onToggle,
  onClose,
  reminders,
  loading,
  error,
  dismissingId,
  onDismiss,
  onSelectPatient,
  onRefresh,
}: RemindersPopoverProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={onToggle}
        aria-label="Recordatorios de citas próximas (24 horas)"
        aria-expanded={open}
        className={`relative flex h-10 items-center gap-2 rounded-xl border px-3 text-sm font-medium transition ${
          open
            ? 'border-sky-300 bg-sky-50 text-sky-800'
            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
        }`}
      >
        <Bell className="h-4 w-4 text-sky-700" />
        <span className="hidden md:inline">Recordatorios</span>
        {reminders.length > 0 && (
          <span className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-teal-600 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white tabular-nums">
            {reminders.length}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Recordatorios de citas en las próximas 24 horas"
          className="absolute right-0 z-40 mt-2 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-elevated sm:w-[390px]"
        >
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Recordatorios (Hoy / Mañana)
              </h3>
              <p className="text-[11px] text-slate-500">
                Actualización automática cada 60 segundos
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onRefresh}
                className="rounded-lg px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-100/70"
              >
                Actualizar
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-600"
                aria-label="Cerrar recordatorios"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="max-h-[380px] overflow-y-auto p-3">
            {loading && reminders.length === 0 ? (
              <div className="space-y-2 py-2">
                <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
                <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
              </div>
            ) : error ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                {error}
              </div>
            ) : reminders.length === 0 ? (
              <div className="py-8 text-center">
                <Clock className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-2 text-sm font-medium text-slate-700">
                  Sin citas pendientes en las próximas 24 h
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Los recordatorios aparecerán aquí automáticamente.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {reminders.map((rem) => (
                  <div
                    key={rem.appointment_id}
                    className="rounded-xl border border-slate-200 bg-white p-3 transition hover:border-sky-200 hover:bg-sky-50/30"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectPatient(rem.patient_id);
                          onClose();
                        }}
                        className="text-left"
                      >
                        <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-slate-900 hover:text-sky-700">
                          <span>{rem.patient_name}</span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                              rem.day_label === 'Hoy'
                                ? 'bg-teal-100 text-teal-800 ring-1 ring-teal-200'
                                : 'bg-sky-100 text-sky-800 ring-1 ring-sky-200'
                            }`}
                          >
                            {rem.day_label}
                          </span>
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600">{rem.message}</p>
                      </button>
                      <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200 tabular-nums">
                        En {rem.hours_remaining} h
                      </span>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {formatDateTime(rem.date_time)}
                      </span>
                      <button
                        type="button"
                        disabled={dismissingId === rem.appointment_id}
                        onClick={() => onDismiss(rem.appointment_id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {dismissingId === rem.appointment_id ? 'Descartando...' : 'Descartar'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
