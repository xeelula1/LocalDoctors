import {
  Archive,
  BookOpen,
  CalendarClock,
  CalendarPlus,
  FileText,
  LogOut,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import type { DoctorPublicDTO } from '../types/api';
import { getInitials } from '../utils/format';

export type ActiveTab = 'patients' | 'appointments' | 'guides' | 'recipe-templates';

interface SidebarProps {
  doctor: DoctorPublicDTO;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onNewAppointment: () => void;
  onOpenBackupModal: () => void;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  description: string;
  Icon: typeof Users;
}> = [
  {
    id: 'patients',
    label: 'Pacientes y Expedientes',
    description: 'Fichas, historial y archivos',
    Icon: Users,
  },
  {
    id: 'appointments',
    label: 'Consultas Pendientes',
    description: 'Agenda y notas clínicas',
    Icon: CalendarClock,
  },
  {
    id: 'guides',
    label: 'Archivos y Guías Personales',
    description: 'Protocolos y biblioteca',
    Icon: BookOpen,
  },
  {
    id: 'recipe-templates',
    label: 'Formato de Récipes',
    description: 'Membretes PDF/Word y márgenes',
    Icon: FileText,
  },
];

export function Sidebar({
  doctor,
  activeTab,
  onSelectTab,
  onNewAppointment,
  onOpenBackupModal,
  onLogout,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-slate-900 text-slate-100">
      <div className="p-4">
        <div className="flex items-center justify-between px-1 py-1">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-600 text-white shadow-sm">
              <Stethoscope className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold tracking-tight text-white">LocalDoctors</p>
              <p className="text-[11px] text-sky-300">Expediente Clínico Local</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            aria-label="Cerrar menú"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onNewAppointment();
            onCloseMobile();
          }}
          className="mt-5 flex w-full items-center justify-between rounded-xl bg-teal-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-500"
        >
          <span className="flex items-center gap-2">
            <CalendarPlus className="h-4 w-4" />
            Nueva Cita
          </span>
          <kbd className="rounded-md bg-teal-700/80 px-1.5 py-0.5 text-[10px] font-medium text-teal-100">
            Ctrl+N
          </kbd>
        </button>

        <nav className="mt-6 space-y-1.5" aria-label="Navegación principal">
          {NAV_ITEMS.map(({ id, label, description, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onSelectTab(id);
                  onCloseMobile();
                }}
                className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                  active
                    ? 'bg-sky-600/20 text-white ring-1 ring-sky-500/40'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <Icon
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    active ? 'text-sky-400' : 'text-slate-400'
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium leading-tight">{label}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">{description}</p>
                </div>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-slate-800 p-4">
        <div className="flex items-center gap-3 rounded-xl bg-slate-800/70 p-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-700 text-xs font-bold text-white">
            {getInitials(doctor.name)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">{doctor.name}</p>
            <p className="truncate text-xs text-sky-300">{doctor.role_title}</p>
            <p className="truncate text-[11px] text-slate-400">@{doctor.username}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            onOpenBackupModal();
            onCloseMobile();
          }}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-sky-700/60 bg-sky-900/40 px-3 py-2 text-xs font-semibold text-sky-200 transition hover:border-sky-500 hover:bg-sky-900/70 hover:text-white"
        >
          <Archive className="h-4 w-4" />
          Copia de Seguridad
        </button>

        <button
          type="button"
          onClick={onLogout}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:border-rose-500/50 hover:bg-rose-950/40 hover:text-rose-200"
        >
          <LogOut className="h-4 w-4" />
          Cerrar sesión
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-72 shrink-0 lg:block">{sidebarContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/55 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
