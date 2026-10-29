import { afterEach, describe, expect, it, vi } from "vitest";
import { appointments, patients, users, whatsappMessages } from "../src/db/schema";
import { reminderWindows, runReminderJob } from "../src/jobs/reminders";
import { buildReminderMessage } from "../src/services/whatsapp";
import { createAdmin, env, testDb, useCleanDb } from "./helpers";

useCleanDb();
afterEach(() => vi.restoreAllMocks());

const wati = { ...env, WATI_API_URL: "https://wati.example/acct", WATI_API_TOKEN: "tok" };
const NOW = new Date("2026-05-10T04:30:00Z"); // 10:00 IST

async function seed(offsetMinutes: number, opts: { whatsapp?: boolean; status?: string } = {}) {
  const admin = (await testDb.select().from(users).limit(1))[0] ?? (await createAdmin());
  const [patient] = await testDb
    .insert(patients)
    .values({
      patientUid: `PAT-${Math.random().toString().slice(2, 8)}`,
      name: "Asha",
      mobile: "919876543210",
      whatsappEnabled: opts.whatsapp ?? true,
      createdBy: admin.id,
    })
    .returning();
  const [appt] = await testDb
    .insert(appointments)
    .values({
      patientId: patient.id,
      scheduledAt: new Date(NOW.getTime() + offsetMinutes * 60_000),
      durationMinutes: 30,
      status: opts.status ?? "scheduled",
      createdBy: admin.id,
    })
    .returning();
  return appt;
}

const okFetch = () => vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));

describe("reminder job", () => {
  it("sends the 2h reminder once, then skips it on the next run", async () => {
    const appt = await seed(2 * 60);
    const fetchSpy = okFetch();

    expect(await runReminderJob(wati, NOW)).toEqual({ sent: 1, failed: 0 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toBe("https://wati.example/acct/api/v1/sendSessionMessage/919876543210");
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer tok" });
    expect(JSON.parse((init as RequestInit).body as string).messageText).toContain("in 2 hours on 10 May 2026 at 12:00 PM");

    expect(await runReminderJob(wati, NOW)).toEqual({ sent: 0, failed: 0 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const logged = await testDb.select().from(whatsappMessages);
    expect(logged).toEqual([expect.objectContaining({ appointmentId: appt.id, messageType: "reminder_2h", status: "sent" })]);
  });

  it("skips non-scheduled appointments and appointments outside the window", async () => {
    await seed(2 * 60, { status: "cancelled" });
    await seed(24 * 60);
    await seed(60);
    const fetchSpy = okFetch();
    expect(await runReminderJob(wati, NOW)).toEqual({ sent: 0, failed: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("does not record a failed send, so the next run retries it", async () => {
    await seed(2 * 60);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope", { status: 500 }));
    expect(await runReminderJob(wati, NOW)).toEqual({ sent: 0, failed: 1 });
    expect(await testDb.select().from(whatsappMessages)).toHaveLength(0);

    const fetchSpy = vi.mocked(globalThis.fetch);
    fetchSpy.mockClear();
    fetchSpy.mockResolvedValue(new Response("{}", { status: 200 }));
    expect(await runReminderJob(wati, NOW)).toEqual({ sent: 1, failed: 0 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("logs instead of calling WATI in mock delivery mode", async () => {
    await seed(2 * 60);
    const fetchSpy = okFetch();
    const mock = { ...env, ENVIRONMENT: "development", WATI_API_URL: "https://x.example", WATI_API_TOKEN: "dev-token" };
    expect(await runReminderJob(mock, NOW)).toEqual({ sent: 1, failed: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();
    const [row] = await testDb.select().from(whatsappMessages);
    expect(row.details).toMatchObject({ delivery: "mock" });
  });

  it("does nothing when WATI is not configured", async () => {
    await seed(2 * 60);
    const fetchSpy = okFetch();
    expect(await runReminderJob(env, NOW)).toEqual({ sent: 0, failed: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("the window covers a 30-minute cron without gaps", () => {
    const [h2] = reminderWindows(NOW);
    expect(h2.to.getTime() - h2.from.getTime()).toBeGreaterThanOrEqual(30 * 60_000);
  });

  it("formats the message in India time", () => {
    expect(buildReminderMessage("Asha", new Date("2026-05-11T04:30:00Z"), "2h")).toBe(
      "Hello Asha,\nThis is a reminder for your dental appointment in 2 hours on 11 May 2026 at 10:00 AM.\n" +
        "Please arrive 5 minutes early. Call us if you need to reschedule.",
    );
  });
});
