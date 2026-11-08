import type { Db } from "../db/client";
import { whatsappMessages, type appointments, type patients } from "../db/schema";
import type { Bindings } from "../env";
import { formatIndiaDate, formatIndiaTime12h } from "../lib/time";
import { logEvent } from "../middleware/core";

export type ReminderType = "2h";

/**
 * "mock" logs messages instead of calling WATI. It applies only outside production, when the
 * WATI token starts with "dev-" or the URL contains "dev-account".
 */
export type DeliveryMode = "wati" | "mock" | "off";

export function deliveryMode(env: Bindings): DeliveryMode {
  const token = (env.WATI_API_TOKEN ?? "").trim().toLowerCase();
  const url = (env.WATI_API_URL ?? "").trim().toLowerCase();
  if ((env.ENVIRONMENT ?? "").toLowerCase() !== "production" && (token.startsWith("dev-") || url.includes("dev-account"))) {
    return "mock";
  }
  return env.WATI_API_URL && env.WATI_API_TOKEN ? "wati" : "off";
}

export function isWhatsappConfigured(env: Bindings): boolean {
  return deliveryMode(env) !== "off";
}

export function buildReminderMessage(patientName: string, scheduledAt: Date, _type: ReminderType): string {
  return (
    `Hello ${patientName},\n` +
    `This is a reminder for your dental appointment in 2 hours ` +
    `on ${formatIndiaDate(scheduledAt)} at ${formatIndiaTime12h(scheduledAt)}.\n` +
    "Please arrive 5 minutes early. Call us if you need to reschedule."
  );
}

export function buildConfirmationMessage(patientName: string, scheduledAt: Date): string {
  return (
    `Hello ${patientName},\n` +
    `Your Vikare Dental Clinic appointment has been booked for ` +
    `${formatIndiaDate(scheduledAt)} at ${formatIndiaTime12h(scheduledAt)}.\n` +
    "Please arrive 5 minutes early. Reply or call us if you need to reschedule."
  );
}

/** Sends a WhatsApp session message through WATI. Throws on a non-2xx response. */
export async function sendSessionMessage(env: Bindings, mobile: string, text: string): Promise<void> {
  if (deliveryMode(env) === "mock") {
    logEvent("info", "whatsapp_mock_message", { mobile, message: text });
    return;
  }
  const base = env.WATI_API_URL!.replace(/\/$/, "");
  const response = await fetch(`${base}/api/v1/sendSessionMessage/${encodeURIComponent(mobile)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.WATI_API_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messageText: text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`WATI responded ${response.status}`);
}

/**
 * Texts the patient that a booking was made, and records it. Does nothing when WhatsApp is off
 * or the patient has opted out (whatsapp_enabled = false), the same rule the reminders follow.
 */
export async function sendAppointmentConfirmation(
  db: Db,
  env: Bindings,
  patient: typeof patients.$inferSelect,
  appointment: typeof appointments.$inferSelect,
): Promise<void> {
  const mode = deliveryMode(env);
  if (mode === "off" || !patient.whatsappEnabled) return;
  const message = buildConfirmationMessage(patient.name, appointment.scheduledAt);
  await sendSessionMessage(env, patient.mobile, message);
  await db.insert(whatsappMessages).values({
    patientId: patient.id,
    appointmentId: appointment.id,
    messageType: "appointment_confirmation",
    status: "sent",
    details: { delivery: mode, message },
  });
}
