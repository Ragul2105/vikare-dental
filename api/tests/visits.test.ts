import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { activityLogs, appointments, medicationMasters, treatmentMasters, visitMedications, visitTreatments } from "../src/db/schema";
import { bucket, call, createAdmin, get, patch, post, testDb, useCleanDb } from "./helpers";

useCleanDb();

async function setup() {
  const admin = await createAdmin();
  const patient = await (await post("/patients", { name: "Visit Patient", mobile: "+919876543213" }, admin.token)).json();
  const [cleaning, filling] = await testDb
    .insert(treatmentMasters)
    .values([{ name: "Cleaning", createdBy: admin.id }, { name: "Filling", createdBy: admin.id }])
    .returning();
  const [ibuprofen] = await testDb
    .insert(medicationMasters)
    .values({ name: "Ibuprofen", defaultDosage: "400mg", createdBy: admin.id })
    .returning();
  return { admin, patient, cleaning, filling, ibuprofen };
}

const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], "x.jpg", { type: "image/jpeg" });

async function createVisit(admin: { token: string }, patientId: string, extra: Record<string, unknown> = {}) {
  const res = await post("/visits", { patient_id: patientId, visit_date: "2026-04-24", ...extra }, admin.token);
  expect(res.status).toBe(201);
  return res.json();
}

describe("visits", () => {
  it("creates a visit with treatments and medications", async () => {
    const { admin, patient, cleaning, filling, ibuprofen } = await setup();
    const res = await post(
      "/visits",
      {
        patient_id: patient.id,
        visit_date: "2026-04-24",
        notes: "Initial visit",
        diagnosis: "General checkup",
        treatment_ids: [cleaning.id, filling.id],
        medication_items: [{ medication_id: ibuprofen.id, dosage: "400mg", quantity: 2 }],
      },
      admin.token,
    );
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data).toMatchObject({ patient_id: patient.id, diagnosis: "General checkup", visit_date: "2026-04-24", photos: [] });
    expect(new Set(data.treatments.map((t: any) => t.treatment_name))).toEqual(new Set(["Cleaning", "Filling"]));
    expect(data.medications).toEqual([
      expect.objectContaining({ medication_name: "Ibuprofen", dosage: "400mg", quantity: 2 }),
    ]);
  });

  it("marks a scheduled appointment completed", async () => {
    const { admin, patient } = await setup();
    const appt = await (
      await post("/appointments", { patient_id: patient.id, scheduled_at: "2026-04-24T10:00:00+05:30", duration_minutes: 30 }, admin.token)
    ).json();
    await createVisit(admin, patient.id, { appointment_id: appt.id });
    expect((await get(`/appointments/${appt.id}`, admin.token).then((r) => r.json())).status).toBe("completed");
  });

  it("refuses an appointment that belongs to another patient", async () => {
    const { admin, patient } = await setup();
    const other = await (await post("/patients", { name: "Other", mobile: "+919876500000" }, admin.token)).json();
    const appt = await (
      await post("/appointments", { patient_id: other.id, scheduled_at: "2026-04-24T10:00:00+05:30", duration_minutes: 30 }, admin.token)
    ).json();
    const res = await post("/visits", { patient_id: patient.id, appointment_id: appt.id, visit_date: "2026-04-24" }, admin.token);
    expect(res.status).toBe(409);
    expect((await testDb.select().from(appointments).where(eq(appointments.id, appt.id)))[0].status).toBe("scheduled");
  });

  it("rolls back the whole visit when a treatment id is unknown", async () => {
    const { admin, patient, cleaning } = await setup();
    const res = await post(
      "/visits",
      { patient_id: patient.id, visit_date: "2026-04-24", treatment_ids: [cleaning.id, "00000000-0000-0000-0000-000000000000"] },
      admin.token,
    );
    expect(res.status).toBe(404);
    expect((await res.json()).message).toContain("Unknown treatment ids");
    const list = await (await get(`/patients/${patient.id}/visits`, admin.token)).json();
    expect(list).toHaveLength(0);
  });

  it("replaces treatments and medications on update, and leaves them alone when omitted", async () => {
    const { admin, patient, cleaning, filling, ibuprofen } = await setup();
    const v = await createVisit(admin, patient.id, {
      treatment_ids: [cleaning.id],
      medication_items: [{ medication_id: ibuprofen.id, dosage: "400mg", quantity: 1 }],
    });

    const notesOnly = await (await patch(`/visits/${v.id}`, { notes: "Updated" }, admin.token)).json();
    expect(notesOnly.notes).toBe("Updated");
    expect(notesOnly.treatments).toHaveLength(1);
    expect(notesOnly.medications).toHaveLength(1);

    const replaced = await (
      await patch(`/visits/${v.id}`, { treatment_ids: [filling.id], medication_items: [] }, admin.token)
    ).json();
    expect(replaced.treatments.map((t: any) => t.treatment_name)).toEqual(["Filling"]);
    expect(replaced.medications).toEqual([]);
    expect(await testDb.select().from(visitTreatments)).toHaveLength(1);
    expect(await testDb.select().from(visitMedications)).toHaveLength(0);
  });

  it("lists a patient's visits newest first", async () => {
    const { admin, patient } = await setup();
    await createVisit(admin, patient.id, { visit_date: "2026-01-05" });
    await createVisit(admin, patient.id, { visit_date: "2026-03-05" });
    const list = await (await get(`/patients/${patient.id}/visits`, admin.token)).json();
    expect(list.map((v: any) => v.visit_date)).toEqual(["2026-03-05", "2026-01-05"]);
  });

  it("404s for unknown visits", async () => {
    const { admin } = await setup();
    expect((await get("/visits/00000000-0000-0000-0000-000000000000", admin.token)).status).toBe(404);
  });
});

describe("visit photos", () => {
  it("uploads, serves via a signed URL, and deletes a photo", async () => {
    const { admin, patient } = await setup();
    const v = await createVisit(admin, patient.id);

    const form = new FormData();
    form.append("files", jpeg());
    form.append("captions", "Before");
    const up = await call("POST", `/visits/${v.id}/photos`, { token: admin.token, form });
    expect(up.status).toBe(201);
    const [photo] = await up.json();
    expect(photo).toMatchObject({ caption: "Before", uploaded_by: admin.id });
    expect(photo.photo_url).toMatch(/^\/api\/v1\/assets\/visit-photos\/2026\/04\/.+\.jpg\?exp=\d+&sig=[0-9a-f]{64}$/);
    expect(bucket.objects.size).toBe(1);

    // The visit response carries a fresh signed URL and the same photo.
    const reloaded = await (await get(`/visits/${v.id}`, admin.token)).json();
    expect(reloaded.photos).toHaveLength(1);

    // The signed URL works without an Authorization header...
    const file = await get(photo.photo_url.replace("/api/v1", ""));
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("image/jpeg");
    expect([...new Uint8Array(await file.arrayBuffer())].slice(0, 2)).toEqual([0xff, 0xd8]);

    // ...but a tampered signature or key does not.
    expect((await get(photo.photo_url.replace("/api/v1", "").replace(/sig=./, "sig=0"))).status).toBe(404);
    expect((await get(photo.photo_url.replace("/api/v1", "").replace("visit-photos", "prescriptions"))).status).toBe(404);

    const del = await call("DELETE", `/visits/${v.id}/photos/${photo.id}`, { token: admin.token });
    expect(del.status).toBe(204);
    expect(bucket.objects.size).toBe(0);
    expect((await call("DELETE", `/visits/${v.id}/photos/${photo.id}`, { token: admin.token })).status).toBe(404);
  });

  it("rejects non-images and too many files", async () => {
    const { admin, patient } = await setup();
    const v = await createVisit(admin, patient.id);

    const pdf = new FormData();
    pdf.append("files", new File(["%PDF"], "x.pdf", { type: "application/pdf" }));
    expect((await call("POST", `/visits/${v.id}/photos`, { token: admin.token, form: pdf })).status).toBe(400);

    const many = new FormData();
    for (let i = 0; i < 11; i++) many.append("files", jpeg());
    expect((await call("POST", `/visits/${v.id}/photos`, { token: admin.token, form: many })).status).toBe(400);
    expect(bucket.objects.size).toBe(0);

    const none = new FormData();
    expect((await call("POST", `/visits/${v.id}/photos`, { token: admin.token, form: none })).status).toBe(400);
  });

  it("expired signatures are refused", async () => {
    const { admin, patient } = await setup();
    const v = await createVisit(admin, patient.id);
    const form = new FormData();
    form.append("files", jpeg());
    const [photo] = await (await call("POST", `/visits/${v.id}/photos`, { token: admin.token, form })).json();
    const expired = photo.photo_url.replace("/api/v1", "").replace(/exp=\d+/, "exp=1000");
    expect((await get(expired)).status).toBe(404);
  });
});

describe("prescriptions", () => {
  it("generates a PDF once and serves it through a signed URL", async () => {
    const { admin, patient, cleaning, ibuprofen } = await setup();
    const v = await createVisit(admin, patient.id, {
      diagnosis: "Cavity with a very long description ".repeat(10),
      treatment_ids: [cleaning.id],
      medication_items: [{ medication_id: ibuprofen.id, dosage: "400mg", quantity: 2 }],
    });

    expect((await get(`/visits/${v.id}/prescription`, admin.token)).status).toBe(404);

    const first = await post(`/visits/${v.id}/prescription`, {}, admin.token);
    expect(first.status).toBe(201);
    const rx = await first.json();
    expect(rx).toMatchObject({ visit_id: v.id });
    expect(rx.pdf_url).toMatch(/\/assets\/prescriptions\/2026\/04\/.+\.pdf\?exp=/);

    const again = await (await post(`/visits/${v.id}/prescription`, {}, admin.token)).json();
    expect(again.id).toBe(rx.id);
    expect(bucket.objects.size).toBe(1);
    expect((await get(`/visits/${v.id}/prescription`, admin.token)).status).toBe(200);

    const pdf = await get(rx.pdf_url.replace("/api/v1", ""));
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    const bytes = new Uint8Array(await pdf.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });

  it("survives text the built-in font cannot draw", async () => {
    const { admin } = await setup();
    const patient = await (await post("/patients", { name: "அஸ்வின் Kumar", mobile: "+919876543299" }, admin.token)).json();
    const v = await createVisit(admin, patient.id, { notes: "வலி\nsecond line" });
    expect((await post(`/visits/${v.id}/prescription`, {}, admin.token)).status).toBe(201);
  });

  it("404s for a missing visit", async () => {
    const { admin } = await setup();
    expect((await post("/visits/00000000-0000-0000-0000-000000000000/prescription", {}, admin.token)).status).toBe(404);
  });
});

describe("activity log for visits", () => {
  it("records visit creation", async () => {
    const { admin, patient } = await setup();
    await createVisit(admin, patient.id);
    const rows = await testDb.select().from(activityLogs).where(eq(activityLogs.entityType, "visits"));
    expect(rows).toHaveLength(1);
  });
});
