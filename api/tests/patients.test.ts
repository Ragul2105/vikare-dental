import { describe, expect, it } from "vitest";
import { call, createAdmin, createStaffUser, del, get, patch, post, useCleanDb } from "./helpers";

useCleanDb();

const newPatient = (over: Record<string, unknown> = {}) => ({ name: "Asha Rao", mobile: "+919876543210", ...over });

describe("patients", () => {
  it("creates patients with sequential UIDs", async () => {
    const admin = await createAdmin();
    const a = await post("/patients", newPatient(), admin.token);
    const b = await post("/patients", newPatient({ name: "Bala K", mobile: "9876543211" }), admin.token);
    expect(a.status).toBe(201);
    expect((await a.json()).patient_uid).toBe("PAT-000001");
    expect((await b.json()).patient_uid).toBe("PAT-000002");
  });

  it("hands out unique UIDs under concurrent creates", async () => {
    const admin = await createAdmin();
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => post("/patients", newPatient({ name: `P${i}`, mobile: `98765432${10 + i}` }), admin.token)),
    );
    const uids = await Promise.all(results.map(async (r) => (await r.json()).patient_uid));
    expect(new Set(uids).size).toBe(8);
  });

  it("returns the documented response shape", async () => {
    const admin = await createAdmin();
    const body = await (await post("/patients", newPatient({ age: 30, gender: "Female" }), admin.token)).json();
    expect(Object.keys(body).sort()).toEqual(
      [
        "address", "age", "allergies", "blood_type", "clinical_flags", "created_at", "current_medications",
        "doctor_name", "gender", "hospitalization_date", "hospitalization_reason", "id", "is_deleted",
        "last_visit_date", "medical_history", "mobile", "name", "past_dental_history", "patient_uid",
        "updated_at", "was_hospitalized", "whatsapp_enabled",
      ].sort(),
    );
    expect(body.whatsapp_enabled).toBe(true);
  });

  describe("duplicate guard", () => {
    it("rejects the same name and mobile, returning the existing patient", async () => {
      const admin = await createAdmin();
      const first = await (await post("/patients", newPatient(), admin.token)).json();
      const res = await post("/patients", newPatient(), admin.token);
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.error_code).toBe("DUPLICATE_PATIENT");
      expect(body.details.patient).toMatchObject({ id: first.id, patient_uid: "PAT-000001", name: "Asha Rao" });
    });

    it("matches regardless of case, spacing and the +91 prefix", async () => {
      const admin = await createAdmin();
      await post("/patients", newPatient(), admin.token);
      const res = await post("/patients", newPatient({ name: "  asha   RAO ", mobile: "9876543210" }), admin.token);
      expect(res.status).toBe(409);
      expect((await res.json()).error_code).toBe("DUPLICATE_PATIENT");
    });

    it("allows different people who share a mobile number, or one name with another number", async () => {
      const admin = await createAdmin();
      await post("/patients", newPatient(), admin.token);
      expect((await post("/patients", newPatient({ name: "Ravi Rao" }), admin.token)).status).toBe(201);
      expect((await post("/patients", newPatient({ mobile: "9000000001" }), admin.token)).status).toBe(201);
    });

    it("can be overridden explicitly, and ignores deleted patients", async () => {
      const admin = await createAdmin();
      const first = await (await post("/patients", newPatient(), admin.token)).json();
      const second = await post("/patients", newPatient({ allow_duplicate: true }), admin.token);
      expect(second.status).toBe(201);
      for (const p of [first, await second.json()]) {
        expect((await del(`/patients/${p.id}?reason=duplicate+test`, admin.token)).status).toBe(200);
      }
      expect((await post("/patients", newPatient(), admin.token)).status).toBe(201);
    });
  });

  it("validates input", async () => {
    const admin = await createAdmin();
    for (const bad of [{ mobile: "123" }, { gender: "x" }, { age: 0 }, { name: "" }]) {
      const res = await post("/patients", newPatient(bad), admin.token);
      expect(res.status, JSON.stringify(bad)).toBe(422);
    }
  });

  it("searches by name, uid and mobile, and paginates", async () => {
    const admin = await createAdmin();
    for (const [i, name] of ["Asha", "Bala", "Chitra"].entries()) {
      await post("/patients", newPatient({ name, mobile: `900000000${i}0` }), admin.token);
    }
    const byName = await (await get("/patients?search=bal", admin.token)).json();
    expect(byName.items.map((p: any) => p.name)).toEqual(["Bala"]);
    expect(byName.total).toBe(1);

    const byUid = await (await get("/patients?search=PAT-000003", admin.token)).json();
    expect(byUid.items.map((p: any) => p.name)).toEqual(["Chitra"]);

    const byMobile = await (await get("/patients?search=90000000010", admin.token)).json();
    expect(byMobile.items.map((p: any) => p.name)).toEqual(["Bala"]);

    const page = await (await get("/patients?page=2&page_size=2", admin.token)).json();
    expect(page).toMatchObject({ total: 3, page: 2, page_size: 2 });
    expect(page.items.map((p: any) => p.name)).toEqual(["Chitra"]);

    // LIKE wildcards in the query are literal characters.
    expect((await (await get("/patients?search=%25", admin.token)).json()).total).toBe(0);
  });

  it("updates only the fields sent, and can clear nullable ones", async () => {
    const admin = await createAdmin();
    const created = await (await post("/patients", newPatient({ age: 40, allergies: "penicillin" }), admin.token)).json();
    const res = await patch(`/patients/${created.id}`, { allergies: null, name: "Asha R" }, admin.token);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ name: "Asha R", allergies: null, age: 40 });
    expect((await patch(`/patients/${created.id}`, {}, admin.token)).status).toBe(200);
  });

  it("soft deletes (admin only, reason required) and hides the patient afterwards", async () => {
    const admin = await createAdmin();
    const staff = await createStaffUser();
    const created = await (await post("/patients", newPatient(), admin.token)).json();

    expect((await del(`/patients/${created.id}?reason=duplicate+record`, staff.token)).status).toBe(403);
    expect((await del(`/patients/${created.id}`, admin.token)).status).toBe(422);
    const ok = await del(`/patients/${created.id}?reason=duplicate+record`, admin.token);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ message: "Patient deleted successfully" });

    expect((await get(`/patients/${created.id}`, admin.token)).status).toBe(404);
    expect((await (await get("/patients", admin.token)).json()).total).toBe(0);
  });

  it("404s for unknown ids and 422s for malformed ids", async () => {
    const admin = await createAdmin();
    const missing = await get("/patients/00000000-0000-0000-0000-000000000000", admin.token);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error_code: "HTTP_ERROR", message: "Patient not found", details: null });
    expect((await get("/patients/not-a-uuid", admin.token)).status).toBe(422);
  });

  it("writes an activity log entry for mutations", async () => {
    const admin = await createAdmin();
    const created = await (await post("/patients", newPatient(), admin.token)).json();
    const logs = await (await get("/activity-logs", admin.token)).json();
    expect(logs.items[0]).toMatchObject({ action: "POST", entity_type: "patients", user_id: admin.id });
    expect(logs.items[0].details).toMatchObject({ path: "/api/v1/patients", status: 201 });
    await patch(`/patients/${created.id}`, { name: "X" }, admin.token);
    const after = await (await get("/activity-logs", admin.token)).json();
    expect(after.total).toBe(2);
    expect(after.items[0]).toMatchObject({ action: "PATCH", entity_id: created.id });
  });
});

describe("authorization on admin routes", () => {
  it("blocks staff from admin-only endpoints", async () => {
    const staff = await createStaffUser();
    expect((await get("/staff", staff.token)).status).toBe(403);
    expect((await get("/activity-logs", staff.token)).status).toBe(403);
    expect((await post("/treatments", { name: "Scaling" }, staff.token)).status).toBe(403);
    expect((await call("GET", "/inventory", { token: staff.token })).status).toBe(403);
    // ...but not from shared endpoints
    expect((await get("/treatments", staff.token)).status).toBe(200);
    expect((await get("/dashboard/summary", staff.token)).status).toBe(200);
  });
});
