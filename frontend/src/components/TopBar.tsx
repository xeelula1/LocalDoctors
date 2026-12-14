import { Menu, Search, UserSearch } from 'lucide-react';
import type { AppointmentReminderDTO } from '../types/api';
import { RemindersPopover } from './RemindersPopover';

interface TopBarProps {
  title: string;
  onOpenMobileMenu: () => void;
  onOpenGlobalSearch: () => void;
  onQuickPatientSearch: () => void;
  reminders: AppointmentReminderDTO[];
  remindersOpen: boolean;
  onToggleReminders: () => void;
  onCloseReminders: () => void;
  remindersLoading: boolean;
  remindersError: string | null;
  dismissingReminderId: number | null;
  onDismissReminder: (appointmentId: number) => void;
  onRefreshReminders: () => void;
  onSelectPatientFromReminder: (patientId: number) => void;
}

export function TopBar({
  title,
  onOpenMobileMenu,
  onOpenGlobalSearch,
  onQuickPatientSearch,
  reminders,
  remindersOpen,
  onToggleReminders,
  onCloseReminders,
  remindersLoading,
  remindersError,
  dismissingReminderId,
  onDismissReminder,
  onRefreshReminders,
  onSelectPatientFromReminder,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
          aria-label="Abrir menú lateral"
        >
          <Menu className="h-5 w-5" />
        </button>
        <h1 className="truncate text-base font-bold text-slate-900 sm:text-lg">{title}</h1>
      </div>

      <div className="flex items-center gap-2 sm:gap-2.5">
        <button
          type="button"
          onClick={onOpenGlobalSearch}
          className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-600 transition hover:border-sky-300 hover:bg-white sm:w-56 md:w-72"
        >
          <Search className="h-4 w-4 shrink-0 text-sky-700" />
          <span className="hidden truncate text-left text-xs text-slate-500 sm:block sm:flex-1">
            Buscar en LocalDoctors...
          </span>
          <kbd className="hidden rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 sm:inline">
            Ctrl+K
          </kbd>
        </button>

        <button
          type="button"
          onClick={onQuickPatientSearch}
          title="Buscar paciente por nombre (Ctrl+P)"
          className="flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:border-sky-300 hover:bg-sky-50/60"
        >
          <UserSearch className="h-4 w-4 text-teal-600" />
          <span className="hidden xl:inline">Pacientes</span>
          <kbd className="hidden rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 sm:inline">
            Ctrl+P
          </kbd>
        </button>

        <RemindersPopover
          open={remindersOpen}
          onToggle={onToggleReminders}
          onClose={onCloseReminders}
          reminders={reminders}
          loading={remindersLoading}
          error={remindersError}
          dismissingId={dismissingReminderId}
          onDismiss={onDismissReminder}
          onSelectPatient={onSelectPatientFromReminder}
          onRefresh={onRefreshReminders}
        />
      </div>
    </header>
  );
}
