import { useCallback, useEffect, useRef, useState } from 'react';
import { Stethoscope } from 'lucide-react';
import {
  dismissReminder,
  getAuthToken,
  getCurrentDoctor,
  listReminders,
  registerUnauthorizedHandler,
  setAuthToken,
} from './api';
import type {
  AppointmentReminderDTO,
  AuthResponseDTO,
  DoctorPublicDTO,
  PatientListItemDTO,
} from './types/api';
import { AppointmentModal } from './components/AppointmentModal';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { PatientFormModal } from './components/PatientFormModal';
import { Sidebar, type ActiveTab } from './components/Sidebar';
import { extractErrorMessage } from './components/StateViews';
import { ToastProvider, useToast } from './components/ToastProvider';
import { TopBar } from './components/TopBar';
import { AppointmentsPage } from './pages/AppointmentsPage';
import { AuthPage } from './pages/AuthPage';
import { GuidesPage } from './pages/GuidesPage';
import { PatientsPage } from './pages/PatientsPage';

const TAB_TITLES: Record<ActiveTab, string> = {
  patients: 'Pacientes y Expedientes',
  appointments: 'Consultas Pendientes',
  guides: 'Archivos y Guías Personales',
};

function LocalDoctorsShell() {
  const { showInfo, showError, showSuccess } = useToast();

  // Estado de autenticación
  const [doctor, setDoctor] = useState<DoctorPublicDTO | null>(null);
  const [bootstrapping, setBootstrapping] = useState<boolean>(() => Boolean(getAuthToken()));

  // Navegación y selección
  const [activeTab, setActiveTab] = useState<ActiveTab>('patients');
  const [selectedPatientId, setSelectedPatientId] = useState<number | null>(null);
  const [selectedAppointmentId, setSelectedAppointmentId] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Refresco cruzado tras mutaciones en modales
  const [refreshSignal, setRefreshSignal] = useState(0);

  // Modales y buscadores
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [patientModalOpen, setPatientModalOpen] = useState(false);
  const [editingPatient, setEditingPatient] = useState<PatientListItemDTO | null>(null);
  const [appointmentModalOpen, setAppointmentModalOpen] = useState(false);
  const [appointmentDefaultPatientId, setAppointmentDefaultPatientId] = useState<number | null>(
    null,
  );

  // Recordatorios 24h
  const [reminders, setReminders] = useState<AppointmentReminderDTO[]>([]);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [remindersLoading, setRemindersLoading] = useState(false);
  const [remindersError, setRemindersError] = useState<string | null>(null);
  const [dismissingReminderId, setDismissingReminderId] = useState<number | null>(null);

  const patientSearchInputRef = useRef<HTMLInputElement>(null);

  const resetAllSessionState = useCallback(() => {
    setAuthToken(null);
    setDoctor(null);
    setActiveTab('patients');
    setSelectedPatientId(null);
    setSelectedAppointmentId(null);
    setMobileMenuOpen(false);
    setGlobalSearchOpen(false);
    setPatientModalOpen(false);
    setEditingPatient(null);
    setAppointmentModalOpen(false);
    setAppointmentDefaultPatientId(null);
    setReminders([]);
    setRemindersOpen(false);
    setRemindersError(null);
    setRefreshSignal(0);
  }, []);

  const handleLogout = useCallback(() => {
    resetAllSessionState();
    showInfo('Sesión cerrada', 'Tu sesión y memoria local se han limpiado por completo.');
  }, [resetAllSessionState, showInfo]);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      resetAllSessionState();
    });
    return () => {
      registerUnauthorizedHandler(null);
    };
  }, [resetAllSessionState]);

  // Validar token existente al arrancar
  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setBootstrapping(false);
      return;
    }

    let active = true;
    const verifySession = async () => {
      try {
        const me = await getCurrentDoctor();
        if (active) setDoctor(me);
      } catch {
        if (active) setAuthToken(null);
      } finally {
        if (active) setBootstrapping(false);
      }
    };
    void verifySession();

    return () => {
      active = false;
    };
  }, []);

  const fetchReminders = useCallback(async () => {
    if (!doctor) return;
    setRemindersLoading(true);
    setRemindersError(null);
    try {
      const list = await listReminders();
      setReminders(list);
    } catch (err) {
      setRemindersError(extractErrorMessage(err, 'No se pudieron cargar los recordatorios.'));
    } finally {
      setRemindersLoading(false);
    }
  }, [doctor]);

  // Recordatorios 24h al iniciar sesión y polling cada 60 segundos
  useEffect(() => {
    if (!doctor) return;
    void fetchReminders();
    const intervalId = window.setInterval(() => {
      void fetchReminders();
    }, 60_000);
    return () => window.clearInterval(intervalId);
  }, [doctor, fetchReminders]);

  const handleDismissReminder = async (appointmentId: number) => {
    setDismissingReminderId(appointmentId);
    try {
      await dismissReminder(appointmentId);
      setReminders((prev) => prev.filter((r) => r.appointment_id !== appointmentId));
      showSuccess('Recordatorio descartado');
    } catch (err) {
      showError('No se pudo descartar el recordatorio', extractErrorMessage(err));
    } finally {
      setDismissingReminderId(null);
    }
  };

  const focusPatientSearch = useCallback(() => {
    setActiveTab('patients');
    window.setTimeout(() => {
      patientSearchInputRef.current?.focus();
      patientSearchInputRef.current?.select();
    }, 60);
  }, []);

  const openNewAppointmentModal = useCallback((patientId: number | null = null) => {
    setAppointmentDefaultPatientId(patientId);
    setAppointmentModalOpen(true);
  }, []);

  const openNewPatientModal = useCallback(() => {
    setEditingPatient(null);
    setPatientModalOpen(true);
  }, []);

  // Atajos de teclado globales (Ctrl+K, Ctrl+P, Ctrl+N)
  useEffect(() => {
    if (!doctor) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        setGlobalSearchOpen((prev) => !prev);
      } else if (key === 'p') {
        e.preventDefault();
        setGlobalSearchOpen(false);
        focusPatientSearch();
      } else if (key === 'n') {
        e.preventDefault();
        setGlobalSearchOpen(false);
        openNewAppointmentModal(activeTab === 'patients' ? selectedPatientId : null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [doctor, activeTab, selectedPatientId, focusPatientSearch, openNewAppointmentModal]);

  const handleAuthenticated = (auth: AuthResponseDTO) => {
    setAuthToken(auth.token);
    setDoctor(auth.doctor);
    setActiveTab('patients');
  };

  const handleExecuteSearchAction = (route: string) => {
    switch (route) {
      case '/patients/new':
        setActiveTab('patients');
        openNewPatientModal();
        break;
      case '/appointments/new':
        openNewAppointmentModal(selectedPatientId);
        break;
      case '/patients':
        setActiveTab('patients');
        break;
      case '/guides':
        setActiveTab('guides');
        break;
      case '/reminders':
        setRemindersOpen(true);
        void fetchReminders();
        break;
      default:
        setActiveTab('patients');
        break;
    }
  };

  if (bootstrapping) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-700 text-white shadow-card">
          <Stethoscope className="h-6 w-6 animate-pulse" />
        </div>
        <p className="mt-4 text-sm font-semibold text-slate-800">
          Iniciando LocalDoctors...
        </p>
        <p className="mt-1 text-xs text-slate-500">Verificando sesión médica local</p>
      </div>
    );
  }

  if (!doctor) {
    return <AuthPage onAuthenticated={handleAuthenticated} />;
  }

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <Sidebar
        doctor={doctor}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onNewAppointment={() =>
          openNewAppointmentModal(activeTab === 'patients' ? selectedPatientId : null)
        }
        onLogout={handleLogout}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          title={TAB_TITLES[activeTab]}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenGlobalSearch={() => setGlobalSearchOpen(true)}
          onQuickPatientSearch={focusPatientSearch}
          reminders={reminders}
          remindersOpen={remindersOpen}
          onToggleReminders={() => setRemindersOpen((prev) => !prev)}
          onCloseReminders={() => setRemindersOpen(false)}
          remindersLoading={remindersLoading}
          remindersError={remindersError}
          dismissingReminderId={dismissingReminderId}
          onDismissReminder={(id) => void handleDismissReminder(id)}
          onRefreshReminders={() => void fetchReminders()}
          onSelectPatientFromReminder={(patientId) => {
            setSelectedPatientId(patientId);
            setActiveTab('patients');
          }}
        />

        <main className="mx-auto w-full max-w-[1600px] flex-1 p-4 sm:p-6">
          {activeTab === 'patients' && (
            <PatientsPage
              selectedPatientId={selectedPatientId}
              onSelectPatientId={setSelectedPatientId}
              searchInputRef={patientSearchInputRef}
              onOpenNewPatientModal={openNewPatientModal}
              onOpenEditPatientModal={(patient) => {
                setEditingPatient(patient);
                setPatientModalOpen(true);
              }}
              onOpenNewAppointmentForPatient={(patientId) =>
                openNewAppointmentModal(patientId)
              }
              refreshSignal={refreshSignal}
            />
          )}

          {activeTab === 'appointments' && (
            <AppointmentsPage
              selectedAppointmentId={selectedAppointmentId}
              onSelectAppointmentId={setSelectedAppointmentId}
              onOpenNewAppointment={() => openNewAppointmentModal(null)}
              onOpenPatientRecord={(patientId) => {
                setSelectedPatientId(patientId);
                setActiveTab('patients');
              }}
              refreshSignal={refreshSignal}
            />
          )}

          {activeTab === 'guides' && <GuidesPage />}
        </main>
      </div>

      <GlobalSearchModal
        open={globalSearchOpen}
        onClose={() => setGlobalSearchOpen(false)}
        onExecuteAction={handleExecuteSearchAction}
        onOpenPatient={(patientId) => {
          setSelectedPatientId(patientId);
          setActiveTab('patients');
        }}
        onOpenAppointment={(appointmentId) => {
          setSelectedAppointmentId(appointmentId);
          setActiveTab('appointments');
        }}
      />

      <PatientFormModal
        open={patientModalOpen}
        patient={editingPatient}
        onClose={() => {
          setPatientModalOpen(false);
          setEditingPatient(null);
        }}
        onSaved={(saved) => {
          setSelectedPatientId(saved.id);
          setActiveTab('patients');
          setRefreshSignal((s) => s + 1);
        }}
      />

      <AppointmentModal
        open={appointmentModalOpen}
        defaultPatientId={appointmentDefaultPatientId}
        onClose={() => setAppointmentModalOpen(false)}
        onCreated={(created) => {
          setSelectedAppointmentId(created.id);
          setRefreshSignal((s) => s + 1);
          void fetchReminders();
        }}
        onRequestNewPatient={() => {
          setActiveTab('patients');
          openNewPatientModal();
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <LocalDoctorsShell />
    </ToastProvider>
  );
}
