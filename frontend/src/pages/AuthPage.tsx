import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  HardDriveUpload,
  Lock,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  ApiError,
  deleteRecentSession,
  getRecentSessions,
  loginDoctor,
  registerDoctor,
} from '../api';
import type {
  AuthResponseDTO,
  RecentSessionDTO,
  RestoreBackupResponseDTO,
} from '../types/api';
import { formatDateTime, getInitials } from '../utils/format';
import { BackupModal, formatRestoreSummaryText } from '../components/BackupModal';
import { extractErrorMessage } from '../components/StateViews';
import { useToast } from '../components/ToastProvider';

interface AuthPageProps {
  onAuthenticated: (auth: AuthResponseDTO) => void;
}

type AuthTab = 'login' | 'register';

export function AuthPage({ onAuthenticated }: AuthPageProps) {
  const { showSuccess, showError } = useToast();
  const [tab, setTab] = useState<AuthTab>('login');

  // Sesiones recientes
  const [recentSessions, setRecentSessions] = useState<RecentSessionDTO[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [removingDoctorId, setRemovingDoctorId] = useState<number | null>(null);

  // Login
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const loginPasswordRef = useRef<HTMLInputElement>(null);

  // Registro (6 campos obligatorios)
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [showRegisterPassword, setShowRegisterPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[] | undefined>>({});
  const [backupModalOpen, setBackupModalOpen] = useState(false);

  useEffect(() => {
    let active = true;
    const loadSessions = async () => {
      setLoadingSessions(true);
      try {
        const list = await getRecentSessions();
        if (active) setRecentSessions(list.slice(0, 3));
      } catch {
        if (active) setRecentSessions([]);
      } finally {
        if (active) setLoadingSessions(false);
      }
    };
    void loadSessions();
    return () => {
      active = false;
    };
  }, []);

  const handleSelectRecentSession = (session: RecentSessionDTO) => {
    setTab('login');
    setErrorMsg(null);
    setFieldErrors({});
    setIdentifier(session.identifier);
    setLoginPassword('');
    window.setTimeout(() => {
      loginPasswordRef.current?.focus();
    }, 20);
  };

  const handleRemoveRecentSession = async (doctorId: number) => {
    setRemovingDoctorId(doctorId);
    try {
      await deleteRecentSession(doctorId);
      setRecentSessions((prev) => prev.filter((s) => s.doctor_id !== doctorId));
      showSuccess('Acceso rápido eliminado');
    } catch (err) {
      showError('No se pudo quitar la sesión', extractErrorMessage(err));
    } finally {
      setRemovingDoctorId(null);
    }
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFieldErrors({});

    if (!identifier.trim() || !loginPassword) {
      setErrorMsg('Ingresa tu usuario o correo electrónico y tu contraseña.');
      return;
    }

    setSubmitting(true);
    try {
      const auth = await loginDoctor({
        identifier: identifier.trim(),
        password: loginPassword,
      });
      showSuccess(`Bienvenido, ${auth.doctor.name}`);
      onAuthenticated(auth);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
        if (err.details) setFieldErrors(err.details);
      } else {
        setErrorMsg('No se pudo iniciar sesión. Verifica tu conexión local.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFieldErrors({});

    setSubmitting(true);
    try {
      const auth = await registerDoctor({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        role_title: roleTitle.trim(),
        email: email.trim(),
        username: username.trim(),
        password: registerPassword,
      });
      showSuccess('Cuenta médica registrada', `Bienvenido, ${auth.doctor.name}`);
      onAuthenticated(auth);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
        if (err.details) setFieldErrors(err.details);
      } else {
        setErrorMsg('No se pudo completar el registro.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-br from-slate-100 via-sky-50/50 to-teal-50/40 lg:flex-row">
      {/* Columna informativa clínica */}
      <div className="flex flex-col justify-between bg-slate-900 px-6 py-8 text-white lg:w-[42%] lg:px-12 lg:py-12">
        <div>
          <div className="inline-flex items-center gap-3 rounded-2xl bg-slate-800/80 px-4 py-2.5 ring-1 ring-slate-700">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-600 text-white">
              <Stethoscope className="h-5 w-5" />
            </div>
            <div>
              <span className="text-base font-bold tracking-tight">LocalDoctors</span>
              <span className="block text-[11px] text-sky-300">
                Consultorio Privado Offline-First
              </span>
            </div>
          </div>

          <h1 className="mt-8 text-2xl font-bold leading-snug text-white sm:text-3xl">
            Gestión clínica local, rápida y segura para tu consultorio.
          </h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-300">
            Administra expedientes médicos, citas, notas clínicas y guías personales sin
            depender de servidores externos. Toda tu información permanece en tu equipo.
          </p>

          <div className="mt-8 space-y-3 text-sm text-slate-300">
            <div className="flex items-start gap-3 rounded-xl bg-slate-800/50 p-3.5">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-teal-400" />
              <div>
                <p className="font-semibold text-white">Acceso exclusivo para doctores</p>
                <p className="text-xs text-slate-400">
                  Cada cuenta médica mantiene sus pacientes, citas y archivos completamente
                  aislados.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-xl bg-slate-800/50 p-3.5">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-sky-400" />
              <div>
                <p className="font-semibold text-white">Sesiones recientes con contraseña</p>
                <p className="text-xs text-slate-400">
                  Selecciona un perfil reciente para agilizar el acceso; la contraseña siempre
                  es obligatoria.
                </p>
              </div>
            </div>
          </div>
        </div>

        <p className="mt-8 text-xs text-slate-400">
          LocalDoctors · Uso clínico local en Windows y ChromeOS
        </p>
      </div>

      {/* Columna de autenticación */}
      <div className="flex flex-1 items-center justify-center px-4 py-8 sm:px-8">
        <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-elevated sm:p-8">
          {/* Pestañas Login / Registro */}
          <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setErrorMsg(null);
                setFieldErrors({});
              }}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-sm font-semibold transition ${
                tab === 'login'
                  ? 'bg-white text-sky-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserCheck className="h-4 w-4" />
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setErrorMsg(null);
                setFieldErrors({});
              }}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-sm font-semibold transition ${
                tab === 'register'
                  ? 'bg-white text-sky-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserPlus className="h-4 w-4" />
              Registrar doctor
            </button>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div>
                <p className="font-semibold">{errorMsg}</p>
              </div>
            </div>
          )}

          {tab === 'login' ? (
            <div className="mt-6">
              {/* Sesiones recientes (hasta 3 tarjetas) */}
              {!loadingSessions && recentSessions.length > 0 && (
                <div className="mb-6">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Sesiones recientes
                    </p>
                    <span className="text-[11px] text-slate-400">
                      Haz clic para completar usuario
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {recentSessions.map((sess) => {
                      const selected =
                        identifier.trim().toLowerCase() === sess.identifier.toLowerCase();
                      return (
                        <div
                          key={sess.doctor_id}
                          className={`group relative rounded-xl border p-2.5 transition ${
                            selected
                              ? 'border-sky-500 bg-sky-50/70 ring-1 ring-sky-200'
                              : 'border-slate-200 bg-slate-50/70 hover:border-sky-300 hover:bg-sky-50/40'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleSelectRecentSession(sess)}
                            className="flex w-full items-start gap-2.5 pr-5 text-left"
                          >
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-700 text-[11px] font-bold text-white">
                              {getInitials(sess.display_name)}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-slate-900">
                                {sess.display_name}
                              </p>
                              <p className="truncate text-[11px] text-sky-700">
                                {sess.role_title}
                              </p>
                              <p className="truncate text-[10px] text-slate-500">
                                @{sess.identifier}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            disabled={removingDoctorId === sess.doctor_id}
                            onClick={() => handleRemoveRecentSession(sess.doctor_id)}
                            title={`Quitar acceso rápido de ${sess.display_name}`}
                            aria-label={`Quitar sesión reciente de ${sess.display_name}`}
                            className="absolute right-1.5 top-1.5 rounded-md p-1 text-slate-400 opacity-75 hover:bg-slate-200 hover:text-slate-700 group-hover:opacity-100"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                          <p className="mt-1.5 truncate text-[10px] text-slate-400 tabular-nums">
                            {formatDateTime(sess.last_login_at)}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Usuario o correo electrónico
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Ej. dra.vargas o elena.vargas@consultorio.local"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                  />
                  {fieldErrors.identifier?.[0] && (
                    <p className="mt-1 text-xs text-rose-600">{fieldErrors.identifier[0]}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Contraseña
                  </label>
                  <div className="relative">
                    <input
                      ref={loginPasswordRef}
                      type={showLoginPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Ingresa tu contraseña"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 pr-10 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-600"
                      aria-label={showLoginPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    >
                      {showLoginPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  {fieldErrors.password?.[0] && (
                    <p className="mt-1 text-xs text-rose-600">{fieldErrors.password[0]}</p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-2 w-full rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-800 disabled:opacity-50"
                >
                  {submitting ? 'Verificando acceso...' : 'Entrar al consultorio'}
                </button>
              </form>
            </div>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="mt-6 space-y-3.5">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Nombre *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="Ej. Elena"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                  />
                  {fieldErrors.first_name?.[0] && (
                    <p className="mt-1 text-xs text-rose-600">{fieldErrors.first_name[0]}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Apellido *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Ej. Vargas"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                  />
                  {fieldErrors.last_name?.[0] && (
                    <p className="mt-1 text-xs text-rose-600">{fieldErrors.last_name[0]}</p>
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Cargo / Especialidad *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                  placeholder="Ej. Medicina Interna, Pediatría, Médico General"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                />
                {fieldErrors.role_title?.[0] && (
                  <p className="mt-1 text-xs text-rose-600">{fieldErrors.role_title[0]}</p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Correo electrónico *
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="elena.vargas@localdoctors.local"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                />
                {fieldErrors.email?.[0] && (
                  <p className="mt-1 text-xs text-rose-600">{fieldErrors.email[0]}</p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Nombre de usuario *
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={40}
                  pattern="^[a-zA-Z0-9._-]+$"
                  title="Letras, números, punto, guion y guion bajo (3 a 40 caracteres)"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="dra.vargas"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Solo letras, números, puntos (.), guiones (-) y guiones bajos (_).
                </p>
                {fieldErrors.username?.[0] && (
                  <p className="mt-1 text-xs text-rose-600">{fieldErrors.username[0]}</p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Contraseña *
                </label>
                <div className="relative">
                  <input
                    type={showRegisterPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    maxLength={128}
                    autoComplete="new-password"
                    value={registerPassword}
                    onChange={(e) => setRegisterPassword(e.target.value)}
                    placeholder="Mínimo 8 caracteres"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 pr-10 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegisterPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-600"
                    aria-label={
                      showRegisterPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
                    }
                  >
                    {showRegisterPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                {fieldErrors.password?.[0] && (
                  <p className="mt-1 text-xs text-rose-600">{fieldErrors.password[0]}</p>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 w-full rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:opacity-50"
              >
                {submitting ? 'Creando cuenta médica...' : 'Crear cuenta de doctor'}
              </button>
            </form>
          )}

          {/* Acceso destacado a restauración de copia de seguridad portátil */}
          <div className="mt-6 border-t border-slate-200 pt-5">
            <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3.5">
              <p className="text-xs font-semibold text-teal-950">
                ¿Traes tu consultorio desde otro equipo?
              </p>
              <p className="mt-0.5 text-[11px] text-teal-800">
                Restaura tu cuenta, pacientes, expedientes y récipes desde un respaldo .zip.
              </p>
              <button
                type="button"
                onClick={() => setBackupModalOpen(true)}
                className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl border border-teal-600 bg-white px-4 py-2 text-xs font-bold text-teal-800 shadow-sm transition hover:bg-teal-600 hover:text-white sm:text-sm"
              >
                <HardDriveUpload className="h-4 w-4" />
                Carga tu copia de seguridad
              </button>
            </div>
          </div>
        </div>
      </div>

      <BackupModal
        open={backupModalOpen}
        mode="restore-only"
        onClose={() => setBackupModalOpen(false)}
        onRestored={(res: RestoreBackupResponseDTO) => {
          showSuccess('Copia de seguridad restaurada', formatRestoreSummaryText(res));
          onAuthenticated({ token: res.token, doctor: res.doctor });
        }}
      />
    </div>
  );
}
