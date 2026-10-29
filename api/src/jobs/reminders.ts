import { and, between, eq, inArray } from "drizzle-orm";
import { createDb } from "../db/client";
import { appointments, patients, whatsappMessages } from "../db/schema";
import type { Bindings } from "../env";
import { logEvent } from "../middleware/core";
import { buildReminderMessage, isWhatsappConfigured, sendSessionMessage, type ReminderType } from "../services/whatsapp";

const MINUTE = 60_000;

/** Reminder windows, wide enough that a 30-minute cron never skips an appointment. */
export function reminderWindows(now: Date): { type: ReminderType; from: Date; to: Date }[] {
  const at = (minutes: number) => new Date(now.getTime() + minutes * MINUTE);
  return [
    { type: "24h", from: at(23 * 60), to: at(25 * 60) },
    { type: "1h", from: at(50), to: at(70) },
  ];
}

export async function runReminderJob(env: Bindings, now: Date = new Date()): Promise<{ sent: number; failed: number }> {
  if (!isWhatsappConfigured(env)) {
    logEvent("info", "reminders_skipped", { reason: "WATI is not configured" });
    return { sent: 0, failed: 0 };
  }

  const { db, close } = createDb(env.DATABASE_URL);
  let sent = 0;
  let failed = 0;
  try {
    for (const window of reminderWindows(now)) {
      const messageType = `reminder_${window.type}`;
      const due = await db
        .select({ appointment: appointments, patient: patients })
        .from(appointments)
        .innerJoin(patients, eq(patients.id, appointments.patientId))
        .where(and(between(appointments.scheduledAt, window.from, window.to), eq(appointments.status, "scheduled")));
      if (due.length === 0) continue;

      // Only look at reminders for the appointments in this window (the Python
      // version loaded every reminder ever sent).
      const alreadySent = new Set(
        (
          await db
            .select({ appointmentId: whatsappMessages.appointmentId })
            .from(whatsappMessages)
            .where(
              and(
                inArray(
                  whatsappMessages.appointmentId,
                  due.map((d) => d.appointment.id),
                ),
                eq(whatsappMessages.messageType, messageType),
                eq(whatsappMessages.status, "sent"),
              ),
            )
        ).map((r) => r.appointmentId),
      );

      for (const { appointment, patient } of due) {
        if (alreadySent.has(appointment.id) || !patient.whatsappEnabled) continue;
        try {
          await sendSessionMessage(
            env,
            patient.mobile,
            buildReminderMessage(patient.name, appointment.scheduledAt, window.type),
          );
          await db
            .insert(whatsappMessages)
            .values({ patientId: patient.id, appointmentId: appointment.id, messageType, status: "sent" })
            .onConflictDoNothing();
          sent++;
        } catch (err) {
          failed++;
          logEvent("warn", "whatsapp_send_failed", { appointment_id: appointment.id, error: String(err) });
        }
      }
    }
  } finally {
    await close();
  }
  logEvent("info", "reminders_finished", { sent, failed });
  return { sent, failed };
}
