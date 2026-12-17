import { useEffect, useState } from 'react';
import { Download, FileText, Printer, Save, Sparkles, X } from 'lucide-react';
import {
  createPatientRecipe,
  downloadPatientRecipe,
  fetchPatientRecipeBlob,
  listRecipeTemplates,
} from '../api';
import type { PatientRecipeDTO, RecipeTemplateDTO } from '../types/api';
import { getTodayIsoDate } from '../utils/format';
import { extractErrorMessage } from './StateViews';
import { useToast } from './ToastProvider';

export async function printPatientRecipeInHiddenIframe(recipe: PatientRecipeDTO): Promise<void> {
  const { blob } = await fetchPatientRecipeBlob(recipe.patient_id, recipe.id, true);
  const objectUrl = URL.createObjectURL(blob);

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  iframe.title = `Impresión récipe ${recipe.id}`;

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    window.setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
      URL.revokeObjectURL(objectUrl);
    }, 1000);
  };

  iframe.onload = () => {
    window.setTimeout(() => {
      try {
        const win = iframe.contentWindow;
        if (win) {
          win.addEventListener('afterprint', cleanup, { once: true });
          win.focus();
          win.print();
        }
      } finally {
        window.setTimeout(cleanup, 60_000);
      }
    }, 150);
  };

  iframe.src = objectUrl;
  document.body.appendChild(iframe);
}

interface RecipeIssueModalProps {
  open: boolean;
  patientId: number | null;
  patientName: string;
  appointmentId?: number | null;
  suggestedText?: string | null;
  onClose: () => void;
  onIssued?: (recipe: PatientRecipeDTO) => void;
}

type SubmitAction = 'save' | 'download' | 'print';

export function RecipeIssueModal({
  open,
  patientId,
  patientName,
  appointmentId = null,
  suggestedText = null,
  onClose,
  onIssued,
}: RecipeIssueModalProps) {
  const { showSuccess, showError, showInfo } = useToast();

  const [templates, setTemplates] = useState<RecipeTemplateDTO[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('clean');
  const [issueDate, setIssueDate] = useState<string>(() => getTodayIsoDate());
  const [medicationsText, setMedicationsText] = useState<string>('');
  const [instructionsText, setInstructionsText] = useState<string>('');
  const [submittingAction, setSubmittingAction] = useState<SubmitAction | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setMedicationsText('');
    setInstructionsText('');
    setIssueDate(getTodayIsoDate());
    setSubmittingAction(null);

    let active = true;
    const loadTemplates = async () => {
      setLoadingTemplates(true);
      try {
        const list = await listRecipeTemplates();
        if (!active) return;
        setTemplates(list);
        const activeTpl = list.find((t) => t.is_active);
        setSelectedTemplateId(activeTpl ? String(activeTpl.id) : 'clean');
      } catch {
        if (!active) return;
        setTemplates([]);
        setSelectedTemplateId('clean');
      } finally {
        if (active) setLoadingTemplates(false);
      }
    };

    void loadTemplates();
    return () => {
      active = false;
    };
  }, [open, patientId, appointmentId]);

  if (!open || patientId === null) return null;

  const selectedTemplate =
    selectedTemplateId === 'clean'
      ? null
      : templates.find((t) => String(t.id) === selectedTemplateId) ?? null;

  const handleIssue = async (action: SubmitAction) => {
    setErrorMsg(null);
    const trimmedMedications = medicationsText.trim();
    const trimmedInstructions = instructionsText.trim();
    if (!trimmedMedications && !trimmedInstructions) {
      setErrorMsg(
        'Escribe al menos los medicamentos recetados o las indicaciones de uso antes de continuar.',
      );
      return;
    }

    setSubmittingAction(action);
    try {
      const templateIdNumber =
        selectedTemplateId === 'clean' ? null : Number(selectedTemplateId);

      const created = await createPatientRecipe(patientId, {
        appointment_id: appointmentId ?? null,
        template_id: Number.isInteger(templateIdNumber) ? templateIdNumber : null,
        medications_text: trimmedMedications || undefined,
        instructions_text: trimmedInstructions || undefined,
        issue_date: issueDate.trim() || undefined,
      });

      if (action === 'download') {
        await downloadPatientRecipe(patientId, created.id, created.original_name);
        showSuccess('Récipe guardado y descargado', created.original_name);
      } else if (action === 'print') {
        if (created.file_type === 'pdf') {
          await printPatientRecipeInHiddenIframe(created);
          showSuccess('Récipe guardado y enviado a impresión', patientName);
        } else {
          await downloadPatientRecipe(patientId, created.id, created.original_name);
          showInfo(
            'Récipe Word descargado',
            'Las plantillas .docx se descargan para imprimirse directamente desde Microsoft Word o LibreOffice.',
          );
        }
      } else {
        showSuccess('Récipe guardado en el historial', patientName);
      }

      onIssued?.(created);
      onClose();
    } catch (err) {
      const msg = extractErrorMessage(err, 'No se pudo emitir el récipe médico.');
      setErrorMsg(msg);
      showError('Error al emitir récipe', msg);
    } finally {
      setSubmittingAction(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="recipe-issue-modal-title"
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-elevated"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h2 id="recipe-issue-modal-title" className="text-base font-semibold text-slate-900">
                Emitir Récipe Médico
              </h2>
              <p className="text-xs text-slate-500">
                Paciente: <strong className="font-semibold text-slate-700">{patientName}</strong>
                {appointmentId ? ` · Consulta #${appointmentId}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submittingAction !== null}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar ventana"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-6 py-5">
          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Plantilla de récipe
              </label>
              <select
                disabled={loadingTemplates || submittingAction !== null}
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              >
                {loadingTemplates && <option value="clean">Cargando plantillas...</option>}
                {templates.map((tpl) => (
                  <option key={tpl.id} value={String(tpl.id)}>
                    {tpl.name} ({tpl.file_type.toUpperCase()})
                    {tpl.is_active ? ' — Activa' : ''}
                  </option>
                ))}
                <option value="clean">Formato limpio estándar (PDF)</option>
              </select>
              {selectedTemplate?.file_type === 'docx' && (
                <p className="mt-1 text-[11px] text-amber-700">
                  Plantilla Word (.docx): al imprimir se descargará el archivo para abrir en Word.
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Fecha de emisión
              </label>
              <input
                type="date"
                disabled={submittingAction !== null}
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
            </div>
          </div>

          {suggestedText && suggestedText.trim().length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-900">
                <Sparkles className="h-3.5 w-3.5 text-sky-700" />
                Notas de la consulta disponibles:
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={submittingAction !== null}
                  onClick={() => setMedicationsText(suggestedText.trim())}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
                >
                  Pegar en Medicamentos
                </button>
                <button
                  type="button"
                  disabled={submittingAction !== null}
                  onClick={() => setInstructionsText(suggestedText.trim())}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
                >
                  Pegar en Indicaciones
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label
                  htmlFor="recipe-medications-text"
                  className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Medicamentos recetados
                </label>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {medicationsText.length} / 10,000
                </span>
              </div>
              <textarea
                id="recipe-medications-text"
                rows={9}
                maxLength={10000}
                autoFocus
                disabled={submittingAction !== null}
                value={medicationsText}
                onChange={(e) => setMedicationsText(e.target.value)}
                placeholder="Ej. Amoxicilina 500 mg — 1 caja&#10;Paracetamol 500 mg — 1 caja"
                className="w-full resize-y rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm leading-relaxed text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Se imprime en la mitad izquierda del récipe
              </p>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label
                  htmlFor="recipe-instructions-text"
                  className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Indicaciones de uso
                </label>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {instructionsText.length} / 10,000
                </span>
              </div>
              <textarea
                id="recipe-instructions-text"
                rows={9}
                maxLength={10000}
                disabled={submittingAction !== null}
                value={instructionsText}
                onChange={(e) => setInstructionsText(e.target.value)}
                placeholder="Ej. Tomar 1 cápsula cada 8 horas durante 7 días.&#10;Tomar 1 tableta cada 6 horas si hay fiebre o dolor."
                className="w-full resize-y rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm leading-relaxed text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Se imprime en la mitad derecha del récipe
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 bg-slate-50/70 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={submittingAction !== null}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 sm:text-sm"
          >
            Omitir / Cerrar
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={submittingAction !== null}
              onClick={() => void handleIssue('save')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 sm:text-sm"
            >
              <Save className="h-4 w-4 text-slate-600" />
              {submittingAction === 'save' ? 'Guardando...' : 'Guardar'}
            </button>

            <button
              type="button"
              disabled={submittingAction !== null}
              onClick={() => void handleIssue('download')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-sky-800 disabled:opacity-50 sm:text-sm"
            >
              <Download className="h-4 w-4" />
              {submittingAction === 'download' ? 'Generando...' : 'Guardar y Descargar'}
            </button>

            <button
              type="button"
              disabled={submittingAction !== null}
              onClick={() => void handleIssue('print')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50 sm:text-sm"
            >
              <Printer className="h-4 w-4" />
              {submittingAction === 'print' ? 'Preparando...' : 'Guardar e Imprimir'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
