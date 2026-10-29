import { and, between, eq, inArray } from "drizzle-orm";
import { createDb } from "../db/client";
import { appointments, patients, whatsappMessages } from "../db/schema";
import type { Bindings } from "../env";
import { logEvent } from "../middleware/core";
import {
  buildReminderMessage,
  deliveryMode,
  sendSessionMessage,
  type ReminderType,
} from "../services/whatsapp";

const MINUTE = 60_000;

/**
 * One reminder, about 2 hours before the appointment. The window is 40 minutes wide so the
 * 30-minute cron never skips an appointment (the unique index stops a second send).
 */
export function reminderWindows(now: Date): { type: ReminderType; from: Date; to: Date }[] {
  const at = (minutes: number) => new Date(now.getTime() + minutes * MINUTE);
  return [{ type: "2h", from: at(100), to: at(140) }];
}

export async function runReminderJob(env: Bindings, now: Date = new Date()): Promise<{ sent: number; failed: number }> {
  const mode = deliveryMode(env);
  if (mode === "off") {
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
        if (alreadySent.has(appointment.id)) continue;
        try {
          const message = buildReminderMessage(patient.name, appointment.scheduledAt, window.type);
          await sendSessionMessage(env, patient.mobile, message);
          await db
            .insert(whatsappMessages)
            .values({
              patientId: patient.id,
              appointmentId: appointment.id,
              messageType,
              status: "sent",
              details: { delivery: mode, message },
            })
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
