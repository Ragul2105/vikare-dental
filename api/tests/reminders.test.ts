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
  it("sends a 24h reminder once, then skips it on the next run", async () => {
    const appt = await seed(24 * 60);
    const fetchSpy = okFetch();

    expect(await runReminderJob(wati, NOW)).toEqual({ sent: 1, failed: 0 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toBe("https://wati.example/acct/api/v1/sendSessionMessage/919876543210");
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer tok" });
    expect(JSON.parse((init as RequestInit).body as string).messageText).toContain("tomorrow on 11 May 2026 at 10:00 AM");

    expect(await runReminderJob(wati, NOW)).toEqual({ sent: 0, failed: 0 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const logged = await testDb.select().from(whatsappMessages);
    expect(logged).toEqual([expect.objectContaining({ appointmentId: appt.id, messageType: "reminder_24h", status: "sent" })]);
  });

  it("sends the 1h reminder for an appointment about an hour away", async () => {
    await seed(60);
    const fetchSpy = okFetch();
    expect(await runReminderJob(wati, NOW)).toMatchObject({ sent: 1 });
    expect(JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string).messageText).toContain("in 1 hour");
  });

  it("skips opted-out patients, non-scheduled appointments and appointments outside the windows", async () => {
    await seed(24 * 60, { whatsapp: false });
    await seed(24 * 60, { status: "cancelled" });
    await seed(5 * 60);
    const fetchSpy = okFetch();
    expect(await runReminderJob(wati, NOW)).toEqual({ sent: 0, failed: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("does not record a failed send, so the next run retries it", async () => {
    await seed(24 * 60);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope", { status: 500 }));
    expect(await runReminderJob(wati, NOW)).toEqual({ sent: 0, failed: 1 });
    expect(await testDb.select().from(whatsappMessages)).toHaveLength(0);

    const fetchSpy = vi.mocked(globalThis.fetch);
    fetchSpy.mockClear();
    fetchSpy.mockResolvedValue(new Response("{}", { status: 200 }));
    expect(await runReminderJob(wati, NOW)).toEqual({ sent: 1, failed: 0 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("does nothing when WATI is not configured", async () => {
    await seed(24 * 60);
    const fetchSpy = okFetch();
    expect(await runReminderJob(env, NOW)).toEqual({ sent: 0, failed: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("windows cover a 30-minute cron without gaps", () => {
    const [h24, h1] = reminderWindows(NOW);
    expect(h24.to.getTime() - h24.from.getTime()).toBeGreaterThanOrEqual(30 * 60_000);
    expect(h1.to.getTime() - h1.from.getTime()).toBeGreaterThanOrEqual(20 * 60_000);
  });

  it("formats the message in India time", () => {
    expect(buildReminderMessage("Asha", new Date("2026-05-11T04:30:00Z"), "24h")).toBe(
      "Hello Asha,\nThis is a reminder for your dental appointment tomorrow on 11 May 2026 at 10:00 AM.\n" +
        "Please arrive 5 minutes early. Call us if you need to reschedule.",
    );
  });
});
