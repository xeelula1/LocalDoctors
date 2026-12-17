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
  BookOpen,
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { deleteGuide, downloadGuide, listGuides, uploadGuide } from '../api';
import type { DoctorGuideDTO } from '../types/api';
import {
  ALLOWED_ACCEPT_ATTR,
  formatFileSize,
  isImageExtension,
  validateClientUploadFile,
} from '../utils/files';
import { formatDate, formatDateTime, getTodayIsoDate } from '../utils/format';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  EmptyState,
  ErrorBanner,
  extractErrorMessage,
  ListSkeleton,
} from '../components/StateViews';
import { useToast } from '../components/ToastProvider';

const SUGGESTED_CATEGORIES = [
  'General',
  'Protocolos Clínicos',
  'Guías Farmacológicas',
  'Formatos y Recetas',
  'Investigación',
];

function GuideFileIcon({ extension }: { extension: string }) {
  const ext = extension.toLowerCase();
  if (isImageExtension(ext)) {
    return <FileImage className="h-5 w-5 text-teal-600" />;
  }
  if (['.xls', '.xlsx', '.ods', '.csv'].includes(ext)) {
    return <FileSpreadsheet className="h-5 w-5 text-emerald-600" />;
  }
  return <FileText className="h-5 w-5 text-sky-700" />;
}

export function GuidesPage() {
  const { showSuccess, showError } = useToast();

  const [guides, setGuides] = useState<DoctorGuideDTO[]>([]);
  const [allCategories, setAllCategories] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('Todas');
  const [searchText, setSearchText] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  // Formulario de subida
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('General');
  const [fileDate, setFileDate] = useState(() => getTodayIsoDate());
  const [uploading, setUploading] = useState(false);

  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [guideToDelete, setGuideToDelete] = useState<DoctorGuideDTO | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadGuides = useCallback(async (cat: string, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const list = await listGuides(cat === 'Todas' ? undefined : cat, signal);
      if (signal?.aborted) return;
      setGuides(list);
      if (cat === 'Todas') {
        const unique = Array.from(new Set(list.map((g) => g.category))).sort((a, b) =>
          a.localeCompare(b, 'es'),
        );
        setAllCategories(unique);
      }
    } catch (err) {
      if (signal?.aborted) return;
      setError(err);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadGuides(selectedCategory, controller.signal);
    return () => controller.abort();
  }, [selectedCategory, loadGuides]);

  const categoryTabs = useMemo(() => {
    const merged = Array.from(new Set([...allCategories, ...guides.map((g) => g.category)]));
    merged.sort((a, b) => a.localeCompare(b, 'es'));
    return ['Todas', ...merged];
  }, [allCategories, guides]);

  const visibleGuides = useMemo(() => {
    const term = searchText.trim().toLowerCase();
    if (!term) return guides;
    return guides.filter(
      (g) =>
        g.title.toLowerCase().includes(term) ||
        g.category.toLowerCase().includes(term) ||
        g.original_name.toLowerCase().includes(term),
    );
  }, [guides, searchText]);

  const handleFilePick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!file) return;

    const validationErr = validateClientUploadFile(file);
    if (validationErr) {
      showError('Archivo no válido', validationErr);
      return;
    }

    setSelectedFile(file);
    if (!title.trim()) {
      const dotIdx = file.name.lastIndexOf('.');
      const baseName = dotIdx > 0 ? file.name.slice(0, dotIdx) : file.name;
      setTitle(baseName);
    }
  };

  const handleUploadSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      showError('Selecciona un archivo', 'Elige primero el documento o guía a subir.');
      return;
    }

    const validationErr = validateClientUploadFile(selectedFile);
    if (validationErr) {
      showError('Archivo no válido', validationErr);
      return;
    }

    setUploading(true);
    try {
      const created = await uploadGuide({
        file: selectedFile,
        title: title.trim() || undefined,
        category: category.trim() || 'General',
        fileDate,
      });

      showSuccess('Guía personal guardada', `${created.title} (${created.category})`);
      setSelectedFile(null);
      setTitle('');
      if (selectedCategory !== 'Todas' && selectedCategory.toLowerCase() !== created.category.toLowerCase()) {
        setSelectedCategory('Todas');
      } else {
        await loadGuides(selectedCategory);
      }
      setAllCategories((prev) =>
        prev.includes(created.category) ? prev : [...prev, created.category],
      );
    } catch (err) {
      showError('No se pudo subir la guía', extractErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (guide: DoctorGuideDTO) => {
    setDownloadingId(guide.id);
    try {
      await downloadGuide(guide.id, guide.original_name);
      showSuccess('Descarga iniciada', guide.original_name);
    } catch (err) {
      showError('No se pudo descargar la guía', extractErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!guideToDelete) return;
    setDeleting(true);
    try {
      await deleteGuide(guideToDelete.id);
      showSuccess('Guía eliminada', guideToDelete.title);
      setGuideToDelete(null);
      await loadGuides(selectedCategory);
    } catch (err) {
      showError('No se pudo eliminar la guía', extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Panel izquierdo: Subir nueva guía o documento personal */}
      <section className="lg:col-span-4">
        <form
          onSubmit={handleUploadSubmit}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <Upload className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Subir guía o archivo personal
              </h2>
              <p className="text-xs text-slate-500">
                Máximo 200 MB · PDF, Office, texto o imágenes
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Archivo *
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept={ALLOWED_ACCEPT_ATTR}
                onChange={handleFilePick}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-center transition hover:border-sky-400 hover:bg-sky-50/40"
              >
                <Upload className="h-6 w-6 text-sky-700" />
                {selectedFile ? (
                  <>
                    <span className="mt-2 max-w-full truncate text-xs font-semibold text-slate-900">
                      {selectedFile.name}
                    </span>
                    <span className="mt-0.5 text-[11px] text-teal-700 tabular-nums">
                      {formatFileSize(selectedFile.size)} · Haz clic para cambiar
                    </span>
                  </>
                ) : (
                  <>
                    <span className="mt-2 text-xs font-semibold text-slate-700">
                      Seleccionar documento local
                    </span>
                    <span className="mt-0.5 text-[11px] text-slate-500">
                      Límite 200 MB por archivo
                    </span>
                  </>
                )}
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Título de la guía
              </label>
              <input
                type="text"
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. Guía hipertensión arterial 2026"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Categoría
              </label>
              <input
                type="text"
                maxLength={80}
                list="guide-categories-list"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="General"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
              <datalist id="guide-categories-list">
                {SUGGESTED_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Fecha de documento
              </label>
              <input
                type="date"
                value={fileDate}
                onChange={(e) => setFileDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="w-full rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {uploading ? 'Subiendo guía...' : 'Guardar en biblioteca personal'}
            </button>
          </div>
        </form>
      </section>

      {/* Panel derecho: Filtros por categoría y listado */}
      <section className="space-y-4 lg:col-span-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FolderKanban className="h-4 w-4 text-sky-700" />
              <h2 className="text-sm font-bold text-slate-900">
                Biblioteca de Guías y Documentos ({visibleGuides.length})
              </h2>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Buscar por título o archivo..."
                className="w-56 rounded-xl border border-slate-300 bg-slate-50 py-1.5 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-sky-600 focus:bg-white sm:w-64 sm:text-sm"
              />
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {categoryTabs.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? 'border-sky-600 bg-sky-700 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-sky-300 hover:bg-sky-50'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {loading ? (
          <ListSkeleton rows={4} />
        ) : error ? (
          <ErrorBanner error={error} onRetry={() => void loadGuides(selectedCategory)} />
        ) : visibleGuides.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="h-6 w-6" />}
            title={
              selectedCategory !== 'Todas'
                ? `Sin guías en "${selectedCategory}"`
                : 'Tu biblioteca personal está vacía'
            }
            description="Sube guías clínicas, manuales farmacológicos, consentimientos o documentos de referencia para tenerlos siempre disponibles localmente."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {visibleGuides.map((guide) => (
              <div
                key={guide.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-card transition hover:border-sky-200"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100">
                    <GuideFileIcon extension={guide.extension} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="inline-block rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800">
                      {guide.category}
                    </span>
                    <h3 className="mt-1.5 truncate text-sm font-bold text-slate-900">
                      {guide.title}
                    </h3>
                    <p className="truncate text-xs text-slate-500">{guide.original_name}</p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <div className="text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-700">
                      Fecha: {formatDate(guide.file_date)}
                    </span>
                    <span className="mx-1.5">·</span>
                    <span className="tabular-nums">{formatFileSize(guide.size_bytes)}</span>
                    <span className="block text-[10px] text-slate-400">
                      Subido {formatDateTime(guide.created_at)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={downloadingId === guide.id}
                      onClick={() => void handleDownload(guide)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {downloadingId === guide.id ? '...' : 'Descargar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setGuideToDelete(guide)}
                      className="rounded-xl border border-slate-200 p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                      title="Eliminar guía"
                      aria-label={`Eliminar ${guide.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmModal
        open={guideToDelete !== null}
        title="¿Eliminar guía personal?"
        description={
          guideToDelete
            ? `Se eliminará "${guideToDelete.title}" (${guideToDelete.original_name}) de tu almacenamiento local.`
            : ''
        }
        confirmLabel="Sí, eliminar guía"
        loading={deleting}
        onCancel={() => setGuideToDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
