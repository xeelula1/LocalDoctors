import type { DatabaseSync } from 'node:sqlite';

const REMINDER_WINDOW_MS = 24 * 3600 * 1000;

export interface AppointmentReminderDTO {
  appointment_id: number;
  patient_id: number;
  patient_name: string;
  date_time: string;
  reason: string;
  hours_remaining: number;
  day_label: 'Hoy' | 'Mañana';
  message: string;
}

interface ReminderRow {
  appointment_id: number;
  patient_id: number;
  patient_name: string;
  date_time: string;
  reason: string;
}

/**
 * Returns active reminders within [now, max(now + 24h, end of tomorrow local)] for the authenticated doctor.
 */
export function getUpcoming24hReminders(
  db: DatabaseSync,
  doctorId: number,
  now: Date = new Date(),
  tzOffsetMinutes: number = now.getTimezoneOffset()
): AppointmentReminderDTO[] {
  const nowMs = now.getTime();
  const safeOffsetMinutes =
    Number.isInteger(tzOffsetMinutes) && tzOffsetMinutes >= -840 && tzOffsetMinutes <= 840
      ? tzOffsetMinutes
      : now.getTimezoneOffset();
  const offsetMs = safeOffsetMinutes * 60_000;
  const localNow = new Date(nowMs - offsetMs);

  const todayEndMs =
    Date.UTC(
      localNow.getUTCFullYear(),
      localNow.getUTCMonth(),
      localNow.getUTCDate(),
      23,
      59,
      59,
      999
    ) + offsetMs;

  const tomorrowEndMs =
    Date.UTC(
      localNow.getUTCFullYear(),
      localNow.getUTCMonth(),
      localNow.getUTCDate() + 1,
      23,
      59,
      59,
      999
    ) + offsetMs;

  const maxMs = Math.max(nowMs + REMINDER_WINDOW_MS, tomorrowEndMs);

  const rows = db
    .prepare(
      `
      SELECT a.id AS appointment_id,
             a.patient_id,
             p.full_name AS patient_name,
             a.date_time,
             a.reason
      FROM appointments a
      JOIN patients p ON a.patient_id = p.id
      WHERE a.doctor_id = ?
        AND p.deleted_at IS NULL
        AND a.status IN ('scheduled', 'confirmed')
        AND a.reminder_dismissed = 0
    `
    )
    .all(doctorId) as unknown as ReminderRow[];

  const reminders: Array<{ sortMs: number; dto: AppointmentReminderDTO }> = [];

  for (const row of rows) {
    const appointmentMs = Date.parse(row.date_time);
    if (Number.isNaN(appointmentMs) || appointmentMs < nowMs || appointmentMs > maxMs) {
      continue;
    }

    const hoursRemaining = Math.round(((appointmentMs - nowMs) / 3_600_000) * 10) / 10;
    const dayLabel: 'Hoy' | 'Mañana' = appointmentMs <= todayEndMs ? 'Hoy' : 'Mañana';

    reminders.push({
      sortMs: appointmentMs,
      dto: {
        appointment_id: Number(row.appointment_id),
        patient_id: Number(row.patient_id),
        patient_name: row.patient_name,
        date_time: row.date_time,
        reason: row.reason,
        hours_remaining: hoursRemaining,
        day_label: dayLabel,
        message: `[${dayLabel}] Cita con ${row.patient_name} en ${hoursRemaining} h (${row.reason}).`,
      },
    });
  }

  reminders.sort((a, b) => a.sortMs - b.sortMs);
  return reminders.map((item) => item.dto);
}

/**
 * Marks a doctor-owned appointment reminder as dismissed.
 */
export function dismissReminder(
  db: DatabaseSync,
  doctorId: number,
  appointmentId: number
): boolean {
  const result = db
    .prepare(
      `
      UPDATE appointments
      SET reminder_dismissed = 1,
          updated_at = datetime('now')
      WHERE id = ?
        AND doctor_id = ?
    `
    )
    .run(appointmentId, doctorId);

  return Number(result.changes) > 0;
}
