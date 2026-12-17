import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Archive,
  Download,
  Eye,
  EyeOff,
  HardDriveUpload,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { exportBackupZip, restoreBackupZip } from '../api';
import type { RestoreBackupResponseDTO } from '../types/api';
import { formatFileSize, validateBackupZipFile } from '../utils/files';
import { extractErrorMessage } from './StateViews';
import { useToast } from './ToastProvider';

interface BackupModalProps {
  open: boolean;
  mode: 'restore-only' | 'full';
  onClose: () => void;
  onRestored: (result: RestoreBackupResponseDTO) => void;
}

export function formatRestoreSummaryText(res: RestoreBackupResponseDTO): string {
  const s = res.summary;
  return `${s.patients_restored} pacientes, ${s.appointments_restored} citas, ${s.patient_files_restored} expedientes, ${s.patient_recipes_restored} récipes y ${s.doctor_guides_restored} guías restauradas.`;
}

export function BackupModal({ open, mode, onClose, onRestored }: BackupModalProps) {
  const { showSuccess, showError } = useToast();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [backupFile, setBackupFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setBackupFile(null);
    setPassword('');
    setShowPassword(false);
    setErrorMsg(null);
    setExporting(false);
    setRestoring(false);
  }, [open]);

  if (!open) return null;

  const handlePickFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!file) return;

    const validationErr = validateBackupZipFile(file);
    if (validationErr) {
      setErrorMsg(validationErr);
      return;
    }

    setErrorMsg(null);
    setBackupFile(file);
  };

  const handleExport = async () => {
    setErrorMsg(null);
    setExporting(true);
    try {
      const filename = await exportBackupZip();
      showSuccess('Copia de seguridad exportada', filename);
    } catch (err) {
      const msg = extractErrorMessage(err, 'No se pudo exportar la copia de seguridad.');
      setErrorMsg(msg);
      showError('Error al exportar copia', msg);
    } finally {
      setExporting(false);
    }
  };

  const handleRestoreSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!backupFile) {
      setErrorMsg('Selecciona el archivo .zip de tu copia de seguridad.');
      return;
    }

    const validationErr = validateBackupZipFile(backupFile);
    if (validationErr) {
      setErrorMsg(validationErr);
      return;
    }

    if (!password) {
      setErrorMsg('Ingresa la contraseña del doctor dueño del respaldo.');
      return;
    }

    setRestoring(true);
    try {
      const result = await restoreBackupZip(backupFile, password);
      onRestored(result);
      onClose();
    } catch (err) {
      const msg = extractErrorMessage(err, 'No se pudo restaurar la copia de seguridad.');
      setErrorMsg(msg);
      showError('No se pudo restaurar la copia', msg);
    } finally {
      setRestoring(false);
    }
  };

  const busy = exporting || restoring;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="backup-modal-title"
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-elevated"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Archive className="h-5 w-5" />
            </div>
            <div>
              <h2 id="backup-modal-title" className="text-base font-semibold text-slate-900">
                {mode === 'full'
                  ? 'Copia de Seguridad Portátil'
                  : 'Carga tu copia de seguridad'}
              </h2>
              <p className="text-xs text-slate-500">
                {mode === 'full'
                  ? 'Exporta o restaura tus pacientes, citas, expedientes, guías y récipes (.zip)'
                  : 'Restaura tu consultorio completo desde un archivo .zip exportado'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar ventana"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto px-6 py-5">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              {errorMsg}
            </div>
          )}

          {mode === 'full' && (
            <section className="rounded-2xl border border-sky-200 bg-sky-50/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-bold text-slate-900">
                    Exportar copia de seguridad (.zip)
                  </h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                    Genera un paquete portátil cifrado con tu cuenta, pacientes, citas, notas,
                    expedientes, guías personales, plantillas y récipes emitidos.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleExport()}
                  className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-sky-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-sky-800 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  {exporting ? 'Generando .zip...' : 'Exportar copia de seguridad (.zip)'}
                </button>
              </div>
            </section>
          )}

          <form onSubmit={handleRestoreSubmit} className="space-y-4">
            <div className="flex items-center gap-2">
              <HardDriveUpload className="h-4 w-4 text-teal-700" />
              <h3 className="text-sm font-bold text-slate-900">Carga tu copia de seguridad</h3>
            </div>

            <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
              <p>
                Por seguridad, necesitas el archivo <strong>.zip</strong> exportado por LocalDoctors
                y la <strong>contraseña original</strong> del doctor propietario de ese respaldo. No
                altera cuentas de otros doctores locales.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Archivo de respaldo (.zip) *
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,application/zip"
                onChange={handlePickFile}
                className="hidden"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-center transition hover:border-teal-500 hover:bg-teal-50/30 disabled:opacity-50"
              >
                <Upload className="h-6 w-6 text-teal-700" />
                {backupFile ? (
                  <>
                    <span className="mt-2 max-w-full truncate text-xs font-semibold text-slate-900">
                      {backupFile.name}
                    </span>
                    <span className="mt-0.5 text-[11px] text-teal-700 tabular-nums">
                      {formatFileSize(backupFile.size)} · Clic para elegir otro .zip
                    </span>
                  </>
                ) : (
                  <>
                    <span className="mt-2 text-xs font-semibold text-slate-700">
                      Seleccionar archivo localDoctors-backup.zip
                    </span>
                    <span className="mt-0.5 text-[11px] text-slate-500">
                      Formato .zip · Máximo 500 MB
                    </span>
                  </>
                )}
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Contraseña de la cuenta del respaldo *
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  disabled={busy}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Contraseña original del doctor del respaldo"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 pr-10 text-sm text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-600"
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy || !backupFile || !password}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
              >
                <HardDriveUpload className="h-4 w-4" />
                {restoring ? 'Restaurando respaldo...' : 'Restaurar copia de seguridad'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
