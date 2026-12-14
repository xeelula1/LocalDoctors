import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Download,
  FileText,
  Search,
  User,
  X,
  Zap,
} from 'lucide-react';
import { downloadGuide, downloadPatientFile, globalSearch } from '../api';
import type { SearchActionItem, SearchResponseDTO } from '../types/api';
import { formatDate, formatDateTime, getAppointmentStatusMeta } from '../utils/format';
import { extractErrorMessage } from './StateViews';
import { useToast } from './ToastProvider';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  onExecuteAction: (route: string) => void;
  onOpenPatient: (patientId: number) => void;
  onOpenAppointment: (appointmentId: number) => void;
}

export function GlobalSearchModal({
  open,
  onClose,
  onExecuteAction,
  onOpenPatient,
  onOpenAppointment,
}: GlobalSearchModalProps) {
  const { showSuccess, showError } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResponseDTO | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setError(null);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await globalSearch(query, controller.signal);
        setResults(data);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(extractErrorMessage(err, 'No se pudo ejecutar la búsqueda global.'));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, query.trim().length === 0 ? 0 : 180);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  const handleActionClick = (action: SearchActionItem) => {
    onClose();
    onExecuteAction(action.route);
  };

  const handleDownloadPatientFile = async (
    patientId: number,
    fileId: number,
    originalName: string,
  ) => {
    try {
      await downloadPatientFile(patientId, fileId, originalName);
      showSuccess('Descarga iniciada', originalName);
    } catch (err) {
      showError('No se pudo descargar el archivo', extractErrorMessage(err));
    }
  };

  const handleDownloadGuide = async (guideId: number, originalName: string) => {
    try {
      await downloadGuide(guideId, originalName);
      showSuccess('Descarga iniciada', originalName);
    } catch (err) {
      showError('No se pudo descargar la guía', extractErrorMessage(err));
    }
  };

  const hasTextResults =
    results &&
    (results.patients.length > 0 ||
      results.appointments.length > 0 ||
      results.files.length > 0 ||
      results.guides.length > 0 ||
      results.actions.length > 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 px-4 pt-12 backdrop-blur-[1px] sm:pt-20"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Buscador global"
        className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-elevated"
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3.5">
          <Search className="h-5 w-5 shrink-0 text-sky-700" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
            }}
            placeholder="Buscar pacientes, citas, expedientes, guías o acciones..."
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 outline-none"
          />
          {loading && (
            <span className="text-xs font-medium text-sky-700">Buscando...</span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar buscador"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-4">
          {error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              {error}
            </div>
          ) : !results ? (
            <div className="space-y-2 py-4">
              <div className="h-10 animate-pulse rounded-xl bg-slate-100" />
              <div className="h-10 animate-pulse rounded-xl bg-slate-100" />
              <div className="h-10 animate-pulse rounded-xl bg-slate-100" />
            </div>
          ) : !hasTextResults ? (
            <div className="py-10 text-center">
              <Search className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-semibold text-slate-700">
                Sin resultados para &ldquo;{query}&rdquo;
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Intenta con otro nombre, motivo de consulta, categoría o archivo.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {results.actions.length > 0 && (
                <section>
                  <h4 className="mb-2 flex items-center gap-1.5 px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <Zap className="h-3.5 w-3.5 text-teal-600" />
                    Acciones rápidas
                  </h4>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {results.actions.map((act) => (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => handleActionClick(act)}
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-left transition hover:border-sky-300 hover:bg-sky-50"
                      >
                        <div>
                          <p className="text-sm font-medium text-slate-900">{act.label}</p>
                          <p className="text-xs text-slate-500">{act.description}</p>
                        </div>
                        <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {results.patients.length > 0 && (
                <section>
                  <h4 className="mb-2 flex items-center gap-1.5 px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <User className="h-3.5 w-3.5 text-sky-700" />
                    Pacientes ({results.patients.length})
                  </h4>
                  <div className="space-y-1.5">
                    {results.patients.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenPatient(p.id);
                        }}
                        className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-left transition hover:border-sky-300 hover:bg-sky-50/50"
                      >
                        <div>
                          <p className="text-sm font-semibold text-slate-900">{p.full_name}</p>
                          <p className="text-xs text-slate-500">
                            {[p.phone, p.email, p.blood_type ? `Grupo ${p.blood_type}` : null]
                              .filter(Boolean)
                              .join(' · ') || 'Sin datos de contacto'}
                          </p>
                        </div>
                        {p.allergies && (
                          <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                            Alergias: {p.allergies}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {results.appointments.length > 0 && (
                <section>
                  <h4 className="mb-2 flex items-center gap-1.5 px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <Calendar className="h-3.5 w-3.5 text-teal-600" />
                    Consultas ({results.appointments.length})
                  </h4>
                  <div className="space-y-1.5">
                    {results.appointments.map((apt) => {
                      const statusMeta = getAppointmentStatusMeta(apt.status);
                      return (
                        <button
                          key={apt.id}
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenAppointment(apt.id);
                          }}
                          className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 text-left transition hover:border-sky-300 hover:bg-sky-50/50"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {apt.patient_name} — {apt.reason}
                            </p>
                            <p className="text-xs text-slate-500 tabular-nums">
                              {formatDateTime(apt.date_time)}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {results.files.length > 0 && (
                <section>
                  <h4 className="mb-2 flex items-center gap-1.5 px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <FileText className="h-3.5 w-3.5 text-sky-700" />
                    Expedientes de pacientes ({results.files.length})
                  </h4>
                  <div className="space-y-1.5">
                    {results.files.map((file) => (
                      <div
                        key={file.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenPatient(file.patient_id);
                          }}
                          className="min-w-0 text-left"
                        >
                          <p className="truncate text-sm font-medium text-slate-900 hover:text-sky-700">
                            {file.original_name}
                          </p>
                          <p className="text-xs text-slate-500">
                            {file.patient_name} · {formatDate(file.file_date)}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleDownloadPatientFile(
                              file.patient_id,
                              file.id,
                              file.original_name,
                            )
                          }
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Descargar
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {results.guides.length > 0 && (
                <section>
                  <h4 className="mb-2 flex items-center gap-1.5 px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <BookOpen className="h-3.5 w-3.5 text-teal-600" />
                    Guías clínicas ({results.guides.length})
                  </h4>
                  <div className="space-y-1.5">
                    {results.guides.map((guide) => (
                      <div
                        key={guide.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">
                            {guide.title}
                          </p>
                          <p className="text-xs text-slate-500">
                            {guide.category} · {guide.original_name} · {formatDate(guide.file_date)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDownloadGuide(guide.id, guide.original_name)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Descargar
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-500">
          <span>Búsqueda local aislada a tu cuenta de doctor</span>
          <span>Esc para cerrar</span>
        </div>
      </div>
    </div>
  );
}
