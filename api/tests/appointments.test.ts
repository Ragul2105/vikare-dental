import { describe, expect, it } from "vitest";
import { appointments } from "../src/db/schema";
import { createAdmin, del, get, patch, post, testDb, useCleanDb } from "./helpers";

useCleanDb();

async function setup() {
  const admin = await createAdmin();
  const patient = await (
    await post("/patients", { name: "Patient One", mobile: "+919876543212" }, admin.token)
  ).json();
  return { admin, patient };
}

const slot = (patient_id: string, scheduled_at: string, duration_minutes = 30) => ({
  patient_id,
  scheduled_at,
  duration_minutes,
});

describe("appointments", () => {
  it("detects overlapping appointments", async () => {
    const { admin, patient } = await setup();
    const first = await post("/appointments", slot(patient.id, "2026-05-10T10:00:00+05:30"), admin.token);
    expect(first.status).toBe(201);

    const clash = await post("/appointments", slot(patient.id, "2026-05-10T10:00:00+05:30"), admin.token);
    expect(clash.status).toBe(409);
    const body = await clash.json();
    expect(body.error_code).toBe("APPOINTMENT_CONFLICT");
    expect(body.details.conflicting_appointment_id).toBe((await first.json()).id);

    // Partial overlap clashes; back-to-back does not.
    expect((await post("/appointments", slot(patient.id, "2026-05-10T10:15:00+05:30"), admin.token)).status).toBe(409);
    expect((await post("/appointments", slot(patient.id, "2026-05-10T10:30:00+05:30"), admin.token)).status).toBe(201);
    expect((await post("/appointments", slot(patient.id, "2026-05-10T09:30:00+05:30"), admin.token)).status).toBe(201);
  });

  it("ignores cancelled appointments when checking conflicts", async () => {
    const { admin, patient } = await setup();
    const a = await (await post("/appointments", slot(patient.id, "2026-05-10T10:00:00+05:30"), admin.token)).json();
    expect((await del(`/appointments/${a.id}`, admin.token)).status).toBe(200);
    expect((await post("/appointments", slot(patient.id, "2026-05-10T10:00:00+05:30"), admin.token)).status).toBe(201);
  });

  it("returns patient_name and an IST timestamp", async () => {
    const { admin, patient } = await setup();
    const res = await post(
      "/appointments",
      { ...slot(patient.id, "2026-05-11T09:30:00+05:30", 45), reason: "Consultation" },
      admin.token,
    );
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      patient_id: patient.id,
      patient_name: "Patient One",
      status: "scheduled",
      scheduled_at: "2026-05-11T09:30:00+05:30",
      duration_minutes: 45,
      reason: "Consultation",
    });
  });

  it("treats timestamps without an offset as India time and normalises UTC input", async () => {
    const { admin, patient } = await setup();
    const naive = await (await post("/appointments", slot(patient.id, "2026-05-12T10:00:00"), admin.token)).json();
    expect(naive.scheduled_at).toBe("2026-05-12T10:00:00+05:30");
    const utc = await (await post("/appointments", slot(patient.id, "2026-05-13T04:30:00Z"), admin.token)).json();
    expect(utc.scheduled_at).toBe("2026-05-13T10:00:00+05:30");
  });

  it("keeps patient_name when patching", async () => {
    const { admin, patient } = await setup();
    const [row] = await testDb
      .insert(appointments)
      .values({
        patientId: patient.id,
        scheduledAt: new Date("2026-05-12T10:00:00Z"),
        durationMinutes: 30,
        createdBy: admin.id,
      })
      .returning();
    const res = await patch(`/appointments/${row.id}`, { reason: "Follow up", duration_minutes: 40 }, admin.token);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ patient_name: "Patient One", duration_minutes: 40, reason: "Follow up" });
  });

  it("does not flag an appointment as conflicting with itself when rescheduled", async () => {
    const { admin, patient } = await setup();
    const a = await (await post("/appointments", slot(patient.id, "2026-05-10T10:00:00+05:30"), admin.token)).json();
    const res = await patch(`/appointments/${a.id}`, { duration_minutes: 60 }, admin.token);
    expect(res.status).toBe(200);
  });

  it("lists using India day boundaries", async () => {
    const { admin, patient } = await setup();
    // 00:15 IST on the 11th is still the 10th in UTC: it must show under the 11th.
    await post("/appointments", slot(patient.id, "2026-05-11T00:15:00+05:30", 20), admin.token);
    await post("/appointments", slot(patient.id, "2026-05-10T23:59:00+05:30", 1 + 4), admin.token);

    const day = await (await get("/appointments?date=2026-05-11&range=day", admin.token)).json();
    expect(day.items).toHaveLength(1);
    expect(day.items[0]).toMatchObject({ patient_name: "Patient One", scheduled_at: "2026-05-11T00:15:00+05:30" });
    expect(day).toMatchObject({ range: "day", date: "2026-05-11" });

    const week = await (await get("/appointments?date=2026-05-10&range=week", admin.token)).json();
    expect(week.items).toHaveLength(2);
  });

  it("enforces the status state machine and records the cancel reason", async () => {
    const { admin, patient } = await setup();
    // Future dates: appointments whose end time has passed are completed automatically.
    const a = await (await post("/appointments", { ...slot(patient.id, "2099-05-10T10:00:00+05:30"), notes: "Bring X-ray" }, admin.token)).json();

    expect((await patch(`/appointments/${a.id}`, { status: "in_progress" }, admin.token)).status).toBe(200);
    expect((await patch(`/appointments/${a.id}`, { status: "completed" }, admin.token)).status).toBe(200);
    // A completed appointment can be reopened.
    expect((await patch(`/appointments/${a.id}`, { status: "scheduled" }, admin.token)).status).toBe(200);
    expect((await patch(`/appointments/${a.id}`, { status: "bogus" }, admin.token)).status).toBe(422);

    const b = await (await post("/appointments", { ...slot(patient.id, "2099-05-10T12:00:00+05:30"), notes: "Bring X-ray" }, admin.token)).json();
    expect((await del(`/appointments/${b.id}?reason=patient+unwell`, admin.token)).status).toBe(200);
    const after = await (await get(`/appointments/${b.id}`, admin.token)).json();
    expect(after).toMatchObject({ status: "cancelled", notes: "Bring X-ray\nCancelled: patient unwell" });
    // A cancelled appointment stays cancelled.
    const reopen = await patch(`/appointments/${b.id}`, { status: "scheduled" }, admin.token);
    expect(reopen.status).toBe(422);
    expect((await reopen.json()).message).toContain("cancelled -> scheduled");
  });

  it("rejects deleted or unknown patients and bad durations", async () => {
    const { admin, patient } = await setup();
    expect(
      (await post("/appointments", slot("00000000-0000-0000-0000-000000000000", "2026-05-10T10:00:00+05:30"), admin.token)).status,
    ).toBe(404);
    expect((await post("/appointments", slot(patient.id, "2026-05-10T10:00:00+05:30", 3), admin.token)).status).toBe(422);
    expect((await post("/appointments", slot(patient.id, "garbage"), admin.token)).status).toBe(422);
  });
});
