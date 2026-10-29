import type { Bindings } from "../env";
import { formatIndiaDate, formatIndiaTime12h } from "../lib/time";

export type ReminderType = "24h" | "1h";

export function isWhatsappConfigured(env: Bindings): boolean {
  return Boolean(env.WATI_API_URL && env.WATI_API_TOKEN);
}

export function buildReminderMessage(patientName: string, scheduledAt: Date, type: ReminderType): string {
  const window = type === "24h" ? "tomorrow" : "in 1 hour";
  return (
    `Hello ${patientName},\n` +
    `This is a reminder for your dental appointment ${window} ` +
    `on ${formatIndiaDate(scheduledAt)} at ${formatIndiaTime12h(scheduledAt)}.\n` +
    "Please arrive 5 minutes early. Call us if you need to reschedule."
  );
}

/** Sends a WhatsApp session message through WATI. Throws on a non-2xx response. */
export async function sendSessionMessage(env: Bindings, mobile: string, text: string): Promise<void> {
  const base = env.WATI_API_URL!.replace(/\/$/, "");
  const response = await fetch(`${base}/api/v1/sendSessionMessage/${encodeURIComponent(mobile)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.WATI_API_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messageText: text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`WATI responded ${response.status}`);
}
