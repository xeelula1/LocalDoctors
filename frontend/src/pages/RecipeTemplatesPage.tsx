import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FileCode2,
  FileText,
  Info,
  Save,
  Sliders,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  deleteRecipeTemplate,
  downloadRecipeTemplateFile,
  fetchRecipeTemplateFileBlob,
  listRecipeTemplates,
  updateRecipeTemplate,
  uploadRecipeTemplate,
} from '../api';
import type { RecipeMargins, RecipeTemplateDTO } from '../types/api';
import { validateRecipeTemplateFile } from '../utils/files';
import { formatDateTime } from '../utils/format';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  EmptyState,
  ErrorBanner,
  extractErrorMessage,
  ListSkeleton,
} from '../components/StateViews';
import { useToast } from '../components/ToastProvider';

const DEFAULT_MARGINS: RecipeMargins = {
  top: 120,
  right: 48,
  bottom: 72,
  left: 48,
  fontSize: 11,
};

function clampMargin(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function RecipeTemplatesPage() {
  const { showSuccess, showError } = useToast();

  const [templates, setTemplates] = useState<RecipeTemplateDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  // Subida de nueva plantilla
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [templateName, setTemplateName] = useState('');
  const [activateOnUpload, setActivateOnUpload] = useState(true);
  const [uploading, setUploading] = useState(false);

  // Plantilla seleccionada para editar márgenes y previsualizar
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editMargins, setEditMargins] = useState<RecipeMargins>(DEFAULT_MARGINS);
  const [savingMargins, setSavingMargins] = useState(false);
  const [activatingId, setActivatingId] = useState<number | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  // Previsualización PDF vía Blob URL
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Eliminación
  const [templateToDelete, setTemplateToDelete] = useState<RecipeTemplateDTO | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadTemplates = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const list = await listRecipeTemplates(signal);
      if (signal?.aborted) return;
      setTemplates(list);
      setSelectedTemplateId((prev) => {
        if (prev !== null && list.some((t) => t.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      if (signal?.aborted) return;
      setError(err);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadTemplates(controller.signal);
    return () => controller.abort();
  }, [loadTemplates]);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) ?? null,
    [templates, selectedTemplateId],
  );

  // Sincronizar editor y cargar vista previa PDF cuando cambia la plantilla seleccionada
  useEffect(() => {
    if (!selectedTemplate) {
      setEditName('');
      setEditMargins(DEFAULT_MARGINS);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setPreviewError(null);
      return;
    }

    setEditName(selectedTemplate.name);
    setEditMargins({ ...selectedTemplate.margins });

    if (selectedTemplate.file_type !== 'pdf') {
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setPreviewError(null);
      setLoadingPreview(false);
      return;
    }

    const controller = new AbortController();
    let createdObjectUrl: string | null = null;

    const loadPdfPreview = async () => {
      setLoadingPreview(true);
      setPreviewError(null);
      try {
        const { blob } = await fetchRecipeTemplateFileBlob(
          selectedTemplate.id,
          true,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        createdObjectUrl = URL.createObjectURL(blob);
        setPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return createdObjectUrl;
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        setPreviewError(extractErrorMessage(err, 'No se pudo cargar la vista previa del PDF.'));
        setPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
      } finally {
        if (!controller.signal.aborted) setLoadingPreview(false);
      }
    };

    void loadPdfPreview();

    return () => {
      controller.abort();
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [selectedTemplate]);

  const handleFilePick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!file) return;

    const validationErr = validateRecipeTemplateFile(file);
    if (validationErr) {
      showError('Plantilla no válida', validationErr);
      return;
    }

    setSelectedFile(file);
    if (!templateName.trim()) {
      const dotIdx = file.name.lastIndexOf('.');
      const base = dotIdx > 0 ? file.name.slice(0, dotIdx) : file.name;
      setTemplateName(base.slice(0, 120));
    }
  };

  const handleUploadSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      showError('Selecciona un archivo', 'Elige un archivo .pdf o .docx para la plantilla.');
      return;
    }

    const validationErr = validateRecipeTemplateFile(selectedFile);
    if (validationErr) {
      showError('Plantilla no válida', validationErr);
      return;
    }

    setUploading(true);
    try {
      const created = await uploadRecipeTemplate({
        file: selectedFile,
        name: templateName.trim() || undefined,
        margins: DEFAULT_MARGINS,
        activate: activateOnUpload,
      });

      showSuccess('Plantilla de récipe guardada', created.name);
      setSelectedFile(null);
      setTemplateName('');
      setSelectedTemplateId(created.id);
      await loadTemplates();
    } catch (err) {
      showError('No se pudo subir la plantilla', extractErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  const handleActivate = async (tpl: RecipeTemplateDTO) => {
    setActivatingId(tpl.id);
    try {
      await updateRecipeTemplate(tpl.id, { is_active: true });
      showSuccess('Plantilla activa actualizada', tpl.name);
      await loadTemplates();
    } catch (err) {
      showError('No se pudo activar la plantilla', extractErrorMessage(err));
    } finally {
      setActivatingId(null);
    }
  };

  const handleSaveMargins = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTemplate) return;

    const normalizedMargins: RecipeMargins = {
      top: clampMargin(editMargins.top, 20, 500, DEFAULT_MARGINS.top),
      right: clampMargin(editMargins.right, 15, 250, DEFAULT_MARGINS.right),
      bottom: clampMargin(editMargins.bottom, 20, 400, DEFAULT_MARGINS.bottom),
      left: clampMargin(editMargins.left, 15, 250, DEFAULT_MARGINS.left),
      fontSize: clampMargin(editMargins.fontSize, 8, 20, DEFAULT_MARGINS.fontSize),
    };

    setSavingMargins(true);
    try {
      await updateRecipeTemplate(selectedTemplate.id, {
        name: editName.trim() || selectedTemplate.name,
        margins: normalizedMargins,
      });
      setEditMargins(normalizedMargins);
      showSuccess('Configuración de plantilla guardada', editName.trim() || selectedTemplate.name);
      await loadTemplates();
    } catch (err) {
      showError('No se pudieron guardar los márgenes', extractErrorMessage(err));
    } finally {
      setSavingMargins(false);
    }
  };

  const handleDownloadTemplate = async (tpl: RecipeTemplateDTO) => {
    setDownloadingId(tpl.id);
    try {
      await downloadRecipeTemplateFile(tpl.id, tpl.original_name);
      showSuccess('Descarga iniciada', tpl.original_name);
    } catch (err) {
      showError('No se pudo descargar la plantilla', extractErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!templateToDelete) return;
    setDeleting(true);
    try {
      await deleteRecipeTemplate(templateToDelete.id);
      showSuccess('Plantilla eliminada', templateToDelete.name);
      if (selectedTemplateId === templateToDelete.id) {
        setSelectedTemplateId(null);
      }
      setTemplateToDelete(null);
      await loadTemplates();
    } catch (err) {
      showError('No se pudo eliminar la plantilla', extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Columna izquierda: Subida + Lista de plantillas */}
      <div className="space-y-5 lg:col-span-5">
        <form
          onSubmit={handleUploadSubmit}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Upload className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Subir plantilla de récipe</h2>
              <p className="text-xs text-slate-500">
                Formatos admitidos: .pdf o .docx (Word) hasta 25 MB
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-3.5">
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={handleFilePick}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-4 text-center transition hover:border-sky-400 hover:bg-sky-50/40"
              >
                <Upload className="h-5 w-5 text-sky-700" />
                {selectedFile ? (
                  <>
                    <span className="mt-1.5 max-w-full truncate text-xs font-semibold text-slate-900">
                      {selectedFile.name}
                    </span>
                    <span className="mt-0.5 text-[11px] text-teal-700">
                      Clic para cambiar archivo
                    </span>
                  </>
                ) : (
                  <>
                    <span className="mt-1.5 text-xs font-semibold text-slate-700">
                      Elegir membrete PDF o Word (.docx)
                    </span>
                    <span className="mt-0.5 text-[11px] text-slate-500">
                      Con tu encabezado, logo o diseño personalizado
                    </span>
                  </>
                )}
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Nombre de la plantilla
              </label>
              <input
                type="text"
                maxLength={120}
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder="Ej. Membrete Consultorio Central"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={activateOnUpload}
                onChange={(e) => setActivateOnUpload(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-sky-700 focus:ring-sky-600"
              />
              Establecer como plantilla activa al subir
            </label>

            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="w-full rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {uploading ? 'Subiendo plantilla...' : 'Guardar plantilla'}
            </button>
          </div>
        </form>

        {/* Guía de impresión para PDF y Word .docx */}
        <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4 text-xs text-sky-950">
          <div className="flex items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" />
            <div>
              <p className="font-semibold text-sky-900">
                Cómo se imprimen tus plantillas (PDF y Word .docx)
              </p>
              <p className="mt-1 leading-relaxed text-sky-800">
                En <strong>plantillas horizontales (2 columnas)</strong>, el sistema rellena
                automáticamente <strong>PACIENTE</strong> y <strong>FECHA</strong> en ambas
                mitades, imprime <strong>Medicamentos</strong> a la izquierda e{' '}
                <strong>Indicaciones de uso</strong> a la derecha (sin agregar el nombre del médico
                porque ya está en tu membrete).
              </p>
              <p className="mt-2 leading-relaxed text-sky-800">
                Para documentos <strong>Word (.docx)</strong> puedes usar estos marcadores
                opcionales:
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {[
                  '{{PACIENTE}}',
                  '{{FECHA}}',
                  '{{MEDICAMENTOS}}',
                  '{{INDICACIONES}}',
                  '{{RECETA}}',
                ].map((tag) => (
                  <code
                    key={tag}
                    className="rounded-md border border-sky-200 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-800"
                  >
                    {tag}
                  </code>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-sky-700">
                Si no incluyes marcadores en el .docx, el sistema agregará automáticamente los datos
                conservando tus encabezados e imágenes.
              </p>
            </div>
          </div>
        </div>

        {/* Listado de plantillas */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card">
          <h2 className="mb-3 text-sm font-bold text-slate-900">
            Mis plantillas ({templates.length})
          </h2>

          {loading ? (
            <ListSkeleton rows={3} />
          ) : error ? (
            <ErrorBanner error={error} onRetry={() => void loadTemplates()} />
          ) : templates.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-6 w-6" />}
              title="Sin plantillas de récipe"
              description="Sube un membrete PDF o Word (.docx). Mientras tanto, al completar citas podrás emitir récipes en formato limpio estándar."
            />
          ) : (
            <div className="space-y-2.5">
              {templates.map((tpl) => {
                const isSelected = tpl.id === selectedTemplateId;
                return (
                  <div
                    key={tpl.id}
                    className={`rounded-xl border p-3.5 transition ${
                      isSelected
                        ? 'border-sky-500 bg-sky-50/60 ring-1 ring-sky-200'
                        : 'border-slate-200 bg-white hover:border-sky-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedTemplateId(tpl.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              tpl.file_type === 'pdf'
                                ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                                : 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200'
                            }`}
                          >
                            {tpl.file_type}
                          </span>
                          {tpl.is_active && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              <CheckCircle2 className="h-3 w-3" />
                              Activa
                            </span>
                          )}
                        </div>
                        <p className="mt-1 truncate text-sm font-bold text-slate-900">{tpl.name}</p>
                        <p className="truncate text-xs text-slate-500">{tpl.original_name}</p>
                        <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
                          Márgenes: S {tpl.margins.top} · I {tpl.margins.bottom} · Izq{' '}
                          {tpl.margins.left} · Der {tpl.margins.right} · {tpl.margins.fontSize} pt
                        </p>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        {!tpl.is_active && (
                          <button
                            type="button"
                            disabled={activatingId === tpl.id}
                            onClick={() => void handleActivate(tpl)}
                            title="Marcar como plantilla activa"
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                          >
                            <Star className="h-3 w-3" />
                            {activatingId === tpl.id ? '...' : 'Activar'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setTemplateToDelete(tpl)}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                          title="Eliminar plantilla"
                          aria-label={`Eliminar ${tpl.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Columna derecha: Editor de márgenes y previsualización */}
      <div className="space-y-5 lg:col-span-7">
        {!selectedTemplate ? (
          <EmptyState
            icon={<Sliders className="h-6 w-6" />}
            title="Selecciona o sube una plantilla"
            description="Aquí podrás ajustar los márgenes de impresión para no tapar tu membrete o decoraciones y previsualizar el PDF."
          />
        ) : (
          <>
            <form
              onSubmit={handleSaveMargins}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Sliders className="h-4 w-4 text-sky-700" />
                    <h2 className="text-base font-bold text-slate-900">
                      Márgenes y tipografía de impresión
                    </h2>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Ajusta la zona de escritura (en puntos) para respetar logos, bordes y firmas.
                    Subida: {formatDateTime(selectedTemplate.created_at)}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {!selectedTemplate.is_active && (
                    <button
                      type="button"
                      disabled={activatingId === selectedTemplate.id}
                      onClick={() => void handleActivate(selectedTemplate)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <Star className="h-3.5 w-3.5" />
                      Marcar Activa
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={downloadingId === selectedTemplate.id}
                    onClick={() => void handleDownloadTemplate(selectedTemplate)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Descargar original
                  </button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Nombre de la plantilla
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Margen superior (top: 20–500 pt)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={500}
                    value={editMargins.top}
                    onChange={(e) =>
                      setEditMargins((m) => ({ ...m, top: Number(e.target.value) }))
                    }
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Margen inferior (bottom: 20–400 pt)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={400}
                    value={editMargins.bottom}
                    onChange={(e) =>
                      setEditMargins((m) => ({ ...m, bottom: Number(e.target.value) }))
                    }
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Margen izquierdo (left: 15–250 pt)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={250}
                    value={editMargins.left}
                    onChange={(e) =>
                      setEditMargins((m) => ({ ...m, left: Number(e.target.value) }))
                    }
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Margen derecho (right: 15–250 pt)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={250}
                    value={editMargins.right}
                    onChange={(e) =>
                      setEditMargins((m) => ({ ...m, right: Number(e.target.value) }))
                    }
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Tamaño de letra (fontSize: 8–20 pt)
                  </label>
                  <input
                    type="number"
                    min={8}
                    max={20}
                    value={editMargins.fontSize}
                    onChange={(e) =>
                      setEditMargins((m) => ({ ...m, fontSize: Number(e.target.value) }))
                    }
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600"
                  />
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setEditMargins(DEFAULT_MARGINS)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-700"
                >
                  Restaurar márgenes recomendados
                </button>
                <button
                  type="submit"
                  disabled={savingMargins}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-sky-800 disabled:opacity-50 sm:text-sm"
                >
                  <Save className="h-4 w-4" />
                  {savingMargins ? 'Guardando...' : 'Guardar márgenes y nombre'}
                </button>
              </div>
            </form>

            {/* Vista previa de la plantilla */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Eye className="h-4 w-4 text-sky-700" />
                  Vista previa de la plantilla
                </h3>
                <span className="text-xs text-slate-500">{selectedTemplate.original_name}</span>
              </div>

              {selectedTemplate.file_type === 'pdf' ? (
                loadingPreview ? (
                  <div className="h-[460px] animate-pulse rounded-xl bg-slate-100" />
                ) : previewError ? (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                    {previewError}
                  </div>
                ) : previewUrl ? (
                  <iframe
                    src={previewUrl}
                    title={`Vista previa de ${selectedTemplate.name}`}
                    className="h-[520px] w-full rounded-xl border border-slate-200 bg-slate-50"
                  />
                ) : null
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
                  <FileCode2 className="mx-auto h-8 w-8 text-indigo-600" />
                  <p className="mt-2 text-sm font-semibold text-slate-800">
                    Plantilla Microsoft Word (.docx)
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Los archivos .docx se rellenan manteniendo tus estilos, tablas e imágenes
                    originales al emitir cada récipe. Usa el botón &ldquo;Descargar original&rdquo;
                    para editarla en Word.
                  </p>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <ConfirmModal
        open={templateToDelete !== null}
        title="¿Eliminar plantilla de récipe?"
        description={
          templateToDelete
            ? `Se eliminará "${templateToDelete.name}" (${templateToDelete.original_name}). Los récipes ya emitidos con esta plantilla se conservarán intactos en el historial de cada paciente.`
            : ''
        }
        confirmLabel="Sí, eliminar plantilla"
        loading={deleting}
        onCancel={() => setTemplateToDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
