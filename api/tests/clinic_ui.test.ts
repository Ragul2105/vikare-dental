import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { appointments, whatsappMessages } from "../src/db/schema";
import { consentPayload, createAdmin, createStaffUser, env, get, patch, post, testDb, useCleanDb } from "./helpers";

useCleanDb();

const FUTURE = "2099-01-10T10:00:00+05:30";
const PAST = "2020-01-10T10:00:00+05:30";

async function setup() {
  const admin = await createAdmin();
  const patient = await (await post("/patients", { name: "Asha Rao", mobile: "+919876543210" }, admin.token)).json();
  return { admin, patient };
}

describe("PIN rules", () => {
  it("accepts only exactly 4 digits", async () => {
    const { admin } = await setup();
    for (const pin of ["123", "12345", "12345678", "12ab"]) {
      expect((await post("/staff", { name: `N${pin}`, role: "staff", pin }, admin.token)).status).toBe(422);
    }
    expect((await post("/staff", { name: "Ok", role: "staff", pin: "4321" }, admin.token)).status).toBe(201);
    const staff = await createStaffUser();
    expect((await post(`/staff/${staff.id}/reset-pin`, { new_pin: "123456" }, admin.token)).status).toBe(422);
  });
});

describe("staff profile", () => {
  it("stores email, mobile, job title and schedule", async () => {
    const { admin } = await setup();
    const created = await post(
      "/staff",
      { name: "Nurse Meena", role: "staff", pin: "4321", email: "m@x.in", mobile: "+919876500000", job_title: "Nurse", schedule: "Mon-Fri" },
      admin.token,
    );
    const body = await created.json();
    expect(body).toMatchObject({ email: "m@x.in", mobile: "+919876500000", job_title: "Nurse", schedule: "Mon-Fri" });
    const updated = await (await patch(`/staff/${body.id}`, { job_title: "Head nurse" }, admin.token)).json();
    expect(updated).toMatchObject({ job_title: "Head nurse", email: "m@x.in" });
    expect((await post("/staff", { name: "Bad", role: "staff", pin: "1234", mobile: "abc" }, admin.token)).status).toBe(422);
  });
});

describe("patient clinical fields", () => {
  it("round-trips the new fields and defaults them", async () => {
    const { admin, patient } = await setup();
    expect(patient).toMatchObject({ clinical_flags: [], was_hospitalized: false, blood_type: null, current_medications: null });

    const updated = await (
      await patch(
        `/patients/${patient.id}`,
        {
          blood_type: "O+",
          clinical_flags: ["diabetic"],
          was_hospitalized: true,
          hospitalization_date: "2024-03-01",
          hospitalization_reason: "Appendectomy",
          current_medications: "Metformin",
          past_dental_history: "Braces",
        },
        admin.token,
      )
    ).json();
    expect(updated).toMatchObject({
      blood_type: "O+",
      clinical_flags: ["diabetic"],
      was_hospitalized: true,
      hospitalization_date: "2024-03-01",
      current_medications: "Metformin",
      past_dental_history: "Braces",
    });
    // An explicit null on a NOT NULL field leaves it unchanged.
    const again = await (await patch(`/patients/${patient.id}`, { clinical_flags: null, was_hospitalized: null }, admin.token)).json();
    expect(again).toMatchObject({ clinical_flags: ["diabetic"], was_hospitalized: true });
  });

  it("reports the latest visit date and doctor on list and detail", async () => {
    const { admin, patient } = await setup();
    expect((await (await get(`/patients/${patient.id}`, admin.token)).json())).toMatchObject({ last_visit_date: null, doctor_name: null });

    await post("/visits", { patient_id: patient.id, visit_date: "2026-01-05", consent: consentPayload() }, admin.token);
    await post("/visits", { patient_id: patient.id, visit_date: "2026-03-09", consent: consentPayload() }, admin.token);
    const detail = await (await get(`/patients/${patient.id}`, admin.token)).json();
    expect(detail).toMatchObject({ last_visit_date: "2026-03-09", doctor_name: "Admin" });
    const list = await (await get("/patients", admin.token)).json();
    expect(list.items[0]).toMatchObject({ last_visit_date: "2026-03-09", doctor_name: "Admin" });
  });
});

describe("visit follow-up", () => {
  it("stores and updates follow-up details", async () => {
    const { admin, patient } = await setup();
    const created = await (
      await post(
        "/visits",
        { patient_id: patient.id, visit_date: "2026-04-24", follow_up_required: true, follow_up_date: "2026-05-01", follow_up_notes: "Recheck", consent: consentPayload() },
        admin.token,
      )
    ).json();
    expect(created).toMatchObject({ follow_up_required: true, follow_up_date: "2026-05-01", follow_up_notes: "Recheck" });
    const updated = await (await patch(`/visits/${created.id}`, { follow_up_required: false }, admin.token)).json();
    expect(updated).toMatchObject({ follow_up_required: false, follow_up_date: "2026-05-01" });
    const plain = await (await post("/visits", { patient_id: patient.id, visit_date: "2026-04-25", consent: consentPayload() }, admin.token)).json();
    expect(plain).toMatchObject({ follow_up_required: false, follow_up_date: null });
  });
});

describe("appointments: practitioner, auto-complete, confirmation", () => {
  it("assigns an active practitioner and returns the name", async () => {
    const { admin, patient } = await setup();
    const staff = await createStaffUser();
    const res = await post(
      "/appointments",
      { patient_id: patient.id, scheduled_at: FUTURE, duration_minutes: 30, assigned_practitioner_id: staff.id },
      admin.token,
    );
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ assigned_practitioner_id: staff.id, practitioner_name: "Staff", status: "scheduled" });

    const missing = await post(
      "/appointments",
      { patient_id: patient.id, scheduled_at: "2099-01-11T10:00:00+05:30", duration_minutes: 30, assigned_practitioner_id: crypto.randomUUID() },
      admin.token,
    );
    expect(missing.status).toBe(404);
  });

  it("completes appointments whose end time has passed", async () => {
    const { admin, patient } = await setup();
    const past = await (await post("/appointments", { patient_id: patient.id, scheduled_at: PAST, duration_minutes: 30 }, admin.token)).json();
    expect(past.status).toBe("scheduled"); // creating does not auto-complete
    const fetched = await (await get(`/appointments/${past.id}`, admin.token)).json();
    expect(fetched.status).toBe("completed");

    const future = await (await post("/appointments", { patient_id: patient.id, scheduled_at: FUTURE, duration_minutes: 30 }, admin.token)).json();
    expect((await (await get(`/appointments/${future.id}`, admin.token)).json()).status).toBe("scheduled");
  });

  it("reopens a completed appointment when it is moved to a new time", async () => {
    const { admin, patient } = await setup();
    const created = await (await post("/appointments", { patient_id: patient.id, scheduled_at: PAST, duration_minutes: 30 }, admin.token)).json();
    await get(`/appointments/${created.id}`, admin.token); // auto-completes
    const moved = await patch(`/appointments/${created.id}`, { scheduled_at: FUTURE }, admin.token);
    expect(moved.status).toBe(200);
    expect((await moved.json()).status).toBe("scheduled");
  });

  it("records a booking confirmation, in mock mode without calling WATI", async () => {
    const { admin, patient } = await setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const mock = { ...env, ENVIRONMENT: "development", WATI_API_URL: "https://dev-account.example", WATI_API_TOKEN: "dev-token" };
    const { call } = await import("./helpers");
    const res = await call("POST", "/appointments", {
      token: admin.token,
      json: { patient_id: patient.id, scheduled_at: FUTURE, duration_minutes: 30 },
      env: mock,
    });
    expect(res.status).toBe(201);
    expect(fetchSpy).not.toHaveBeenCalled();
    const [row] = await testDb.select().from(whatsappMessages);
    expect(row).toMatchObject({ messageType: "appointment_confirmation", status: "sent" });
    expect((row.details as any).message).toContain("booked for 10 Jan 2099 at 10:00 AM");
    fetchSpy.mockRestore();
  });

  it("sends no confirmation to a patient who opted out of WhatsApp", async () => {
    const { admin } = await setup();
    const optedOut = await (
      await post("/patients", { name: "No WhatsApp", mobile: "+919876543299", whatsapp_enabled: false }, admin.token)
    ).json();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const wati = { ...env, WATI_API_URL: "https://wati.example/acct", WATI_API_TOKEN: "tok" };
    const { call } = await import("./helpers");
    const res = await call("POST", "/appointments", {
      token: admin.token,
      json: { patient_id: optedOut.id, scheduled_at: FUTURE, duration_minutes: 30 },
      env: wati,
    });
    expect(res.status).toBe(201);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await testDb.select().from(whatsappMessages)).toHaveLength(0);
    fetchSpy.mockRestore();
  });

  it("books fine, and logs nothing, when WhatsApp is not configured", async () => {
    const { admin, patient } = await setup();
    const res = await post("/appointments", { patient_id: patient.id, scheduled_at: FUTURE, duration_minutes: 30 }, admin.token);
    expect(res.status).toBe(201);
    expect(await testDb.select().from(whatsappMessages)).toHaveLength(0);
    expect(await testDb.select().from(appointments).where(eq(appointments.id, (await res.json()).id))).toHaveLength(1);
  });
});

describe("dashboard", () => {
  it("includes the new analytics fields", async () => {
    const { admin } = await setup();
    const body = await (await get("/dashboard/summary", admin.token)).json();
    expect(body).toMatchObject({ completed_today: 0, new_patients_this_month: 1, top_treatments: [] });
    expect(body.appointment_trend).toHaveLength(6);
    expect(body.appointment_trend.every((m: any) => typeof m.month === "string" && m.count === 0)).toBe(true);
  });
});
