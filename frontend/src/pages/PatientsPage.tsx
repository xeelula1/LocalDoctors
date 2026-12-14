import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type RefObject,
} from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Calendar,
  CalendarPlus,
  Check,
  Download,
  Edit3,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Phone,
  Plus,
  Search,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  ApiError,
  deletePatient,
  deletePatientFile,
  downloadPatientFile,
  exportPatientFilesZip,
  getPatientDetail,
  listPatients,
  updateAppointment,
  uploadPatientFile,
} from '../api';
import type {
  AppointmentStatus,
  PatientDetailAppointmentDTO,
  PatientDetailDTO,
  PatientListItemDTO,
} from '../types/api';
import {
  ALLOWED_ACCEPT_ATTR,
  formatFileSize,
  isImageExtension,
  validateClientUploadFile,
} from '../utils/files';
import {
  calculateAge,
  formatDate,
  formatDateTime,
  getAppointmentStatusMeta,
  getTodayIsoDate,
} from '../utils/format';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  DetailSkeleton,
  EmptyState,
  ErrorBanner,
  extractErrorMessage,
  ListSkeleton,
} from '../components/StateViews';
import { useToast } from '../components/ToastProvider';

interface PatientsPageProps {
  selectedPatientId: number | null;
  onSelectPatientId: (patientId: number | null) => void;
  searchInputRef: RefObject<HTMLInputElement>;
  onOpenNewPatientModal: () => void;
  onOpenEditPatientModal: (patient: PatientListItemDTO) => void;
  onOpenNewAppointmentForPatient: (patientId: number) => void;
  refreshSignal: number;
}

function FileIcon({ extension }: { extension: string }) {
  const ext = extension.toLowerCase();
  if (isImageExtension(ext)) {
    return <FileImage className="h-5 w-5 text-teal-600" />;
  }
  if (['.xls', '.xlsx', '.ods', '.csv'].includes(ext)) {
    return <FileSpreadsheet className="h-5 w-5 text-emerald-600" />;
  }
  return <FileText className="h-5 w-5 text-sky-700" />;
}

export function PatientsPage({
  selectedPatientId,
  onSelectPatientId,
  searchInputRef,
  onOpenNewPatientModal,
  onOpenEditPatientModal,
  onOpenNewAppointmentForPatient,
  refreshSignal,
}: PatientsPageProps) {
  const { showSuccess, showError, showWarning } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [patients, setPatients] = useState<PatientListItemDTO[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<unknown>(null);

  const [detail, setDetail] = useState<PatientDetailDTO | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<unknown>(null);

  // Mobile detail switch
  const [mobileShowDetail, setMobileShowDetail] = useState(false);

  // Subida de expediente
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadDate, setUploadDate] = useState<string>(() => getTodayIsoDate());
  const [uploadingFile, setUploadingFile] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const [downloadingFileId, setDownloadingFileId] = useState<number | null>(null);

  // Confirmaciones de eliminación
  const [confirmDeletePatient, setConfirmDeletePatient] = useState(false);
  const [deletingPatient, setDeletingPatient] = useState(false);
  const [fileToDelete, setFileToDelete] = useState<{ id: number; name: string } | null>(null);
  const [deletingFile, setDeletingFile] = useState(false);

  // Edición rápida de notas/estado de una cita dentro del expediente
  const [editingAppointmentId, setEditingAppointmentId] = useState<number | null>(null);
  const [quickStatus, setQuickStatus] = useState<AppointmentStatus>('scheduled');
  const [quickNotes, setQuickNotes] = useState('');
  const [savingQuickAppointment, setSavingQuickAppointment] = useState(false);

  const loadPatients = useCallback(
    async (query: string, signal?: AbortSignal) => {
      setLoadingList(true);
      setListError(null);
      try {
        const list = await listPatients(query, signal);
        if (signal?.aborted) return;
        setPatients(list);
        if (
          selectedPatientId === null &&
          list.length > 0 &&
          window.innerWidth >= 1024
        ) {
          onSelectPatientId(list[0].id);
        }
      } catch (err) {
        if (signal?.aborted) return;
        setListError(err);
      } finally {
        if (!signal?.aborted) setLoadingList(false);
      }
    },
    [onSelectPatientId, selectedPatientId],
  );

  useEffect(() => {
    const controller = new AbortController();
    const delay = searchQuery.trim().length === 0 ? 0 : 180;
    const timer = window.setTimeout(() => {
      void loadPatients(searchQuery, controller.signal);
    }, delay);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [searchQuery, refreshSignal, loadPatients]);

  const loadPatientDetail = useCallback(async (patientId: number, signal?: AbortSignal) => {
    setLoadingDetail(true);
    setDetailError(null);
    try {
      const data = await getPatientDetail(patientId, signal);
      if (signal?.aborted) return;
      setDetail(data);
    } catch (err) {
      if (signal?.aborted) return;
      setDetailError(err);
      setDetail(null);
    } finally {
      if (!signal?.aborted) setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    if (selectedPatientId === null) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    const controller = new AbortController();
    setEditingAppointmentId(null);
    void loadPatientDetail(selectedPatientId, controller.signal);
    return () => {
      controller.abort();
    };
  }, [selectedPatientId, refreshSignal, loadPatientDetail]);

  const handleSelectPatient = (patientId: number) => {
    onSelectPatientId(patientId);
    setMobileShowDetail(true);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !detail) return;

    const validationError = validateClientUploadFile(file);
    if (validationError) {
      showError('Archivo no válido', validationError);
      return;
    }

    setUploadingFile(true);
    try {
      const created = await uploadPatientFile(detail.patient.id, file, uploadDate);
      showSuccess('Expediente cargado', `${created.original_name} (${formatDate(created.file_date)})`);
      await Promise.all([
        loadPatientDetail(detail.patient.id),
        loadPatients(searchQuery),
      ]);
    } catch (err) {
      showError('Error al subir archivo', extractErrorMessage(err));
    } finally {
      setUploadingFile(false);
    }
  };

  const handleDownloadFile = async (fileId: number, originalName: string) => {
    if (!detail) return;
    setDownloadingFileId(fileId);
    try {
      await downloadPatientFile(detail.patient.id, fileId, originalName);
      showSuccess('Archivo descargado', originalName);
    } catch (err) {
      showError('No se pudo descargar el archivo', extractErrorMessage(err));
    } finally {
      setDownloadingFileId(null);
    }
  };

  const handleExportZip = async () => {
    if (!detail) return;
    setExportingZip(true);
    try {
      const filename = await exportPatientFilesZip(detail.patient.id);
      showSuccess('Carpeta exportada', filename);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMPTY_PATIENT_FOLDER') {
        showWarning(
          'Expediente sin archivos',
          'Este paciente aún no tiene archivos cargados para generar el archivo .zip.',
        );
      } else {
        showError('Error al exportar expediente', extractErrorMessage(err));
      }
    } finally {
      setExportingZip(false);
    }
  };

  const handleConfirmDeleteFile = async () => {
    if (!detail || !fileToDelete) return;
    setDeletingFile(true);
    try {
      await deletePatientFile(detail.patient.id, fileToDelete.id);
      showSuccess('Archivo eliminado', fileToDelete.name);
      setFileToDelete(null);
      await Promise.all([
        loadPatientDetail(detail.patient.id),
        loadPatients(searchQuery),
      ]);
    } catch (err) {
      showError('No se pudo eliminar el archivo', extractErrorMessage(err));
    } finally {
      setDeletingFile(false);
    }
  };

  const handleConfirmDeletePatient = async () => {
    if (!detail) return;
    setDeletingPatient(true);
    try {
      await deletePatient(detail.patient.id);
      showSuccess('Paciente eliminado', detail.patient.full_name);
      setConfirmDeletePatient(false);
      onSelectPatientId(null);
      setMobileShowDetail(false);
      await loadPatients(searchQuery);
    } catch (err) {
      showError('No se pudo eliminar el paciente', extractErrorMessage(err));
    } finally {
      setDeletingPatient(false);
    }
  };

  const startQuickEditAppointment = (apt: PatientDetailAppointmentDTO) => {
    setEditingAppointmentId(apt.id);
    setQuickStatus(apt.status);
    setQuickNotes(apt.notes ?? '');
  };

  const saveQuickEditAppointment = async (appointmentId: number) => {
    if (!detail) return;
    setSavingQuickAppointment(true);
    try {
      await updateAppointment(appointmentId, {
        status: quickStatus,
        notes: quickNotes.trim() ? quickNotes.trim() : null,
      });
      showSuccess('Consulta actualizada');
      setEditingAppointmentId(null);
      await loadPatientDetail(detail.patient.id);
    } catch (err) {
      showError('No se pudo actualizar la consulta', extractErrorMessage(err));
    } finally {
      setSavingQuickAppointment(false);
    }
  };

  const latestAppointment = detail?.appointments[0] ?? null;
  const patientAge = detail ? calculateAge(detail.patient.date_of_birth) : null;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Columna izquierda: Listado y búsqueda de pacientes */}
      <section
        className={`lg:col-span-5 xl:col-span-4 ${
          mobileShowDetail && selectedPatientId !== null ? 'hidden lg:block' : 'block'
        }`}
      >
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Pacientes ({patients.length})
              </h2>
              <p className="text-xs text-slate-500">Búsqueda instantánea por nombre</p>
            </div>
            <button
              type="button"
              onClick={onOpenNewPatientModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-700 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-sky-800"
            >
              <UserPlus className="h-4 w-4" />
              Nuevo Paciente
            </button>
          </div>

          <div className="relative mt-3.5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar paciente por nombre... (Ctrl+P)"
              aria-label="Buscar paciente por nombre"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-none transition focus:border-sky-600 focus:bg-white focus:ring-2 focus:ring-sky-100"
            />
          </div>

          <div className="mt-4 max-h-[calc(100vh-260px)] space-y-2.5 overflow-y-auto pr-1">
            {loadingList ? (
              <ListSkeleton rows={4} />
            ) : listError ? (
              <ErrorBanner error={listError} onRetry={() => void loadPatients(searchQuery)} />
            ) : patients.length === 0 ? (
              <EmptyState
                icon={<Users className="h-6 w-6" />}
                title={
                  searchQuery.trim()
                    ? 'Sin coincidencias'
                    : 'Aún no tienes pacientes registrados'
                }
                description={
                  searchQuery.trim()
                    ? `No se encontraron pacientes con "${searchQuery.trim()}".`
                    : 'Registra tu primer paciente para administrar su ficha médica y expedientes.'
                }
                action={
                  searchQuery.trim() ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Limpiar búsqueda
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onOpenNewPatientModal}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800"
                    >
                      <Plus className="h-4 w-4" />
                      Registrar primer paciente
                    </button>
                  )
                }
              />
            ) : (
              patients.map((patient) => {
                const isSelected = patient.id === selectedPatientId;
                return (
                  <button
                    key={patient.id}
                    type="button"
                    onClick={() => handleSelectPatient(patient.id)}
                    className={`w-full rounded-xl border p-3.5 text-left transition ${
                      isSelected
                        ? 'border-sky-500 bg-sky-50/70 ring-1 ring-sky-200'
                        : 'border-slate-200 bg-white hover:border-sky-300 hover:bg-slate-50/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-slate-900">{patient.full_name}</p>
                      {patient.blood_type && (
                        <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                          {patient.blood_type}
                        </span>
                      )}
                    </div>

                    {patient.allergies && (
                      <p className="mt-1 inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                        Alergias: {patient.allergies}
                      </p>
                    )}

                    <div className="mt-2 space-y-0.5 text-xs text-slate-500">
                      <p className="truncate">
                        Última consulta:{' '}
                        <span className="font-medium text-slate-700">
                          {patient.last_appointment_at
                            ? `${formatDate(patient.last_appointment_at)}${
                                patient.last_appointment_reason
                                  ? ` · ${patient.last_appointment_reason}`
                                  : ''
                              }`
                            : 'Sin consultas previas'}
                        </span>
                      </p>
                      {patient.next_appointment_at && (
                        <p className="truncate text-teal-700">
                          Próxima cita: {formatDateTime(patient.next_appointment_at)}
                        </p>
                      )}
                    </div>

                    <div className="mt-2.5 flex items-center gap-3 text-[11px] font-medium text-slate-500">
                      <span>{patient.appointments_count} citas</span>
                      <span>·</span>
                      <span>{patient.files_count} archivos</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </section>

      {/* Columna derecha: Detalle clínico, historial y expedientes */}
      <section
        className={`lg:col-span-7 xl:col-span-8 ${
          mobileShowDetail || selectedPatientId !== null ? 'block' : 'hidden lg:block'
        }`}
      >
        {selectedPatientId === null ? (
          <EmptyState
            icon={<FolderOpen className="h-6 w-6" />}
            title="Selecciona un paciente"
            description="Elige un paciente del listado para consultar sus datos clínicos, historial de citas, notas médicas y expedientes."
            action={
              <button
                type="button"
                onClick={onOpenNewPatientModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
              >
                <UserPlus className="h-4 w-4" />
                Nuevo Paciente
              </button>
            }
          />
        ) : loadingDetail ? (
          <DetailSkeleton />
        ) : detailError ? (
          <ErrorBanner
            error={detailError}
            onRetry={() => void loadPatientDetail(selectedPatientId)}
          />
        ) : detail ? (
          <div className="space-y-5">
            {/* Cabecera del paciente */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileShowDetail(false)}
                    className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-sky-700 lg:hidden"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Volver al listado
                  </button>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-xl font-bold text-slate-900">
                      {detail.patient.full_name}
                    </h2>
                    {detail.patient.blood_type && (
                      <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800 ring-1 ring-sky-200">
                        Grupo {detail.patient.blood_type}
                      </span>
                    )}
                    {patientAge !== null && (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                        {patientAge} años
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Registrado el {formatDate(detail.patient.created_at)}
                    {detail.patient.gender ? ` · ${detail.patient.gender}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenNewAppointmentForPatient(detail.patient.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-700"
                  >
                    <CalendarPlus className="h-4 w-4" />
                    Nueva Cita
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenEditPatientModal(detail.patient)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Editar ficha
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeletePatient(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    title="Eliminar paciente"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {detail.patient.allergies && (
                <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                  <span>
                    <strong className="font-semibold">Alergias:</strong>{' '}
                    {detail.patient.allergies}
                  </span>
                </div>
              )}

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Fecha de nacimiento
                  </p>
                  <p className="mt-0.5 text-sm font-medium text-slate-900">
                    {formatDate(detail.patient.date_of_birth)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Teléfono y correo
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-sm font-medium text-slate-900">
                    <Phone className="h-3.5 w-3.5 text-slate-400" />
                    {detail.patient.phone || 'Sin teléfono'}
                  </p>
                  {detail.patient.email && (
                    <p className="mt-0.5 truncate text-xs text-slate-600">
                      {detail.patient.email}
                    </p>
                  )}
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:col-span-2 xl:col-span-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Contacto de emergencia
                  </p>
                  <p className="mt-0.5 text-sm font-medium text-slate-900">
                    {detail.patient.emergency_contact || 'No registrado'}
                  </p>
                  {detail.patient.emergency_phone && (
                    <p className="mt-0.5 text-xs text-slate-600">
                      {detail.patient.emergency_phone}
                    </p>
                  )}
                </div>
              </div>

              {detail.patient.clinical_summary && (
                <div className="mt-4 rounded-xl border border-slate-200 bg-sky-50/40 p-3.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-sky-800">
                    Resumen clínico / antecedentes
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
                    {detail.patient.clinical_summary}
                  </p>
                </div>
              )}
            </div>

            {/* Última consulta e historial de citas */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                    <Calendar className="h-4 w-4 text-sky-700" />
                    Última consulta e historial ({detail.appointments.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Edición rápida de notas médicas y estado directamente en cada cita
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenNewAppointmentForPatient(detail.patient.id)}
                  className="text-xs font-semibold text-sky-700 hover:text-sky-800"
                >
                  + Agendar cita
                </button>
              </div>

              {latestAppointment ? (
                <div className="mt-4 space-y-3">
                  {detail.appointments.map((apt, index) => {
                    const statusMeta = getAppointmentStatusMeta(apt.status);
                    const isEditing = editingAppointmentId === apt.id;
                    const isLatest = index === 0;

                    return (
                      <div
                        key={apt.id}
                        className={`rounded-xl border p-4 ${
                          isLatest
                            ? 'border-sky-200 bg-sky-50/35'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              {isLatest && (
                                <span className="rounded-md bg-sky-700 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                                  Más reciente
                                </span>
                              )}
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}
                              >
                                {statusMeta.label}
                              </span>
                              <span className="text-xs font-medium text-slate-600 tabular-nums">
                                {formatDateTime(apt.date_time)} ({apt.duration_minutes} min)
                              </span>
                            </div>
                            <p className="mt-1.5 text-sm font-semibold text-slate-900">
                              {apt.reason}
                            </p>
                          </div>

                          {!isEditing && (
                            <button
                              type="button"
                              onClick={() => startQuickEditAppointment(apt)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Editar nota / estado
                            </button>
                          )}
                        </div>

                        {isEditing ? (
                          <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
                            <div className="flex flex-wrap items-center gap-3">
                              <label className="text-xs font-semibold text-slate-600">
                                Estado:
                              </label>
                              <select
                                value={quickStatus}
                                onChange={(e) =>
                                  setQuickStatus(e.target.value as AppointmentStatus)
                                }
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-sky-600"
                              >
                                <option value="scheduled">Programada</option>
                                <option value="confirmed">Confirmada</option>
                                <option value="in_progress">En curso</option>
                                <option value="completed">Completada</option>
                                <option value="cancelled">Cancelada</option>
                              </select>
                            </div>

                            <textarea
                              rows={4}
                              maxLength={8000}
                              value={quickNotes}
                              onChange={(e) => setQuickNotes(e.target.value)}
                              placeholder="Notas clínicas de la consulta..."
                              className="w-full resize-y rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                            />

                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingAppointmentId(null)}
                                disabled={savingQuickAppointment}
                                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                disabled={savingQuickAppointment}
                                onClick={() => void saveQuickEditAppointment(apt.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-sky-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                              >
                                <Check className="h-3.5 w-3.5" />
                                {savingQuickAppointment ? 'Guardando...' : 'Guardar nota'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
                            {apt.notes ? (
                              <p className="whitespace-pre-wrap leading-relaxed">{apt.notes}</p>
                            ) : (
                              <span className="italic text-slate-400">
                                Sin notas clínicas registradas para esta consulta.
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-4 rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
                  Este paciente todavía no tiene consultas registradas.
                </div>
              )}
            </div>

            {/* Expedientes cargados y exportación .zip */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                    <FolderOpen className="h-4 w-4 text-teal-600" />
                    Expedientes cargados ({detail.files.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    PDF, Office, texto/CSV e imágenes hasta 25 MB etiquetados por fecha
                  </p>
                </div>

                <button
                  type="button"
                  disabled={exportingZip}
                  onClick={() => void handleExportZip()}
                  className="inline-flex items-center gap-2 rounded-xl border border-sky-700 bg-sky-700 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-sky-800 disabled:opacity-50"
                >
                  <Archive className="h-4 w-4" />
                  {exportingZip
                    ? 'Generando .zip...'
                    : 'Descargar Carpeta Completa (.zip)'}
                </button>
              </div>

              {/* Barra de subida con fecha */}
              <div className="mt-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                    Fecha del documento
                  </label>
                  <input
                    type="date"
                    value={uploadDate}
                    onChange={(e) => setUploadDate(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-sky-600"
                  />
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ALLOWED_ACCEPT_ATTR}
                  onChange={(e) => void handleFileChange(e)}
                  className="hidden"
                />

                <button
                  type="button"
                  disabled={uploadingFile}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-xl border border-teal-600 bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:opacity-50"
                >
                  <Upload className="h-4 w-4" />
                  {uploadingFile ? 'Subiendo archivo...' : 'Subir archivo al expediente'}
                </button>
                <p className="text-[11px] text-slate-500">
                  Se actualiza automáticamente al terminar la carga.
                </p>
              </div>

              {/* Listado de archivos */}
              {detail.files.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
                  No hay archivos en el expediente de este paciente. Sube resultados de
                  laboratorio, recetas o imágenes clínicas.
                </div>
              ) : (
                <div className="mt-4 divide-y divide-slate-200 rounded-xl border border-slate-200">
                  {detail.files.map((file) => (
                    <div
                      key={file.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50/70"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100">
                          <FileIcon extension={file.extension} />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {file.original_name}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            <span className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                              Fecha: {formatDate(file.file_date)}
                            </span>
                            <span className="tabular-nums">
                              {formatFileSize(file.size_bytes)}
                            </span>
                            <span>· Subido {formatDateTime(file.created_at)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={downloadingFileId === file.id}
                          onClick={() => void handleDownloadFile(file.id, file.original_name)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 disabled:opacity-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                          {downloadingFileId === file.id ? 'Descargando...' : 'Descargar'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setFileToDelete({ id: file.id, name: file.original_name })
                          }
                          className="rounded-xl border border-slate-200 p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                          title="Eliminar archivo"
                          aria-label={`Eliminar ${file.original_name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </section>

      <ConfirmModal
        open={confirmDeletePatient}
        title="¿Eliminar paciente del listado activo?"
        description={
          detail
            ? `Se ocultará a ${detail.patient.full_name} de tu lista activa y recordatorios.`
            : ''
        }
        confirmLabel="Sí, eliminar paciente"
        loading={deletingPatient}
        onCancel={() => setConfirmDeletePatient(false)}
        onConfirm={() => void handleConfirmDeletePatient()}
      />

      <ConfirmModal
        open={fileToDelete !== null}
        title="¿Eliminar archivo del expediente?"
        description={
          fileToDelete
            ? `El archivo "${fileToDelete.name}" se eliminará de forma permanente del equipo.`
            : ''
        }
        confirmLabel="Sí, eliminar archivo"
        loading={deletingFile}
        onCancel={() => setFileToDelete(null)}
        onConfirm={() => void handleConfirmDeleteFile()}
      />
    </div>
  );
}
