import { describe, expect, it } from "vitest";
import { call, createAdmin, createStaffUser, del, get, patch, post, useCleanDb } from "./helpers";

useCleanDb();

describe("staff", () => {
  it("creates, lists, updates, deactivates and resets PINs", async () => {
    const admin = await createAdmin();
    const created = await post("/staff", { name: "Nurse Meena", role: "staff", pin: "4321" }, admin.token);
    expect(created.status).toBe(201);
    const nurse = await created.json();
    expect(Object.keys(nurse).sort()).toEqual(
      ["created_at", "email", "id", "is_active", "job_title", "last_login_at", "mobile", "name", "role", "schedule", "updated_at"].sort(),
    );

    expect((await post("/staff", { name: "Nurse Meena", role: "staff", pin: "4321" }, admin.token)).status).toBe(409);
    expect((await post("/staff", { name: "Bad", role: "staff", pin: "12ab" }, admin.token)).status).toBe(422);
    expect((await post("/staff", { name: "Bad", role: "owner", pin: "1234" }, admin.token)).status).toBe(422);

    // Her new PIN works, and a reset replaces it.
    expect((await post("/auth/login", { user_id: nurse.id, pin: "4321" })).status).toBe(200);
    expect((await post(`/staff/${nurse.id}/reset-pin`, { new_pin: "8765" }, admin.token)).status).toBe(200);
    expect((await post("/auth/login", { user_id: nurse.id, pin: "4321" })).status).toBe(401);
    expect((await post("/auth/login", { user_id: nurse.id, pin: "8765" })).status).toBe(200);

    const renamed = await patch(`/staff/${nurse.id}`, { name: "Meena S" }, admin.token);
    expect((await renamed.json()).name).toBe("Meena S");
    expect((await patch(`/staff/${nurse.id}`, { name: "Admin" }, admin.token)).status).toBe(409);

    expect((await del(`/staff/${nurse.id}`, admin.token)).status).toBe(200);
    expect((await post("/auth/login", { user_id: nurse.id, pin: "8765" })).status).toBe(401);
    expect((await (await get("/staff", admin.token)).json()).items).toHaveLength(2);
  });

  it("a PIN reset clears a lockout", async () => {
    const admin = await createAdmin();
    const staff = await createStaffUser();
    for (let i = 0; i < 5; i++) await post("/auth/login", { user_id: staff.id, pin: "0000" });
    expect((await post("/auth/login", { user_id: staff.id, pin: "5678" })).status).toBe(429);
    await post(`/staff/${staff.id}/reset-pin`, { new_pin: "5678" }, admin.token);
    expect((await post("/auth/login", { user_id: staff.id, pin: "5678" })).status).toBe(200);
  });

  it("paginates activity logs", async () => {
    const admin = await createAdmin();
    for (const n of ["A", "B", "C"]) await post("/treatments", { name: n }, admin.token);
    const page = await (await get("/activity-logs?page=1&page_size=2", admin.token)).json();
    expect(page).toMatchObject({ total: 3, page: 1, page_size: 2 });
    expect(page.items).toHaveLength(2);
    expect(page.items[0]).toMatchObject({ entity_type: "treatments", action: "POST" });
  });
});

describe("masters", () => {
  it("manages treatments and hides inactive ones from the list", async () => {
    const admin = await createAdmin();
    const t = await (await post("/treatments", { name: "Scaling", description: "Dental scaling" }, admin.token)).json();
    expect(t).toMatchObject({ name: "Scaling", is_active: true });
    expect((await post("/treatments", { name: "Scaling" }, admin.token)).status).toBe(409);

    const renamed = await (await patch(`/treatments/${t.id}`, { name: "Deep Scaling" }, admin.token)).json();
    expect(renamed.name).toBe("Deep Scaling");
    await patch(`/treatments/${t.id}`, { is_active: false }, admin.token);
    expect((await (await get("/treatments", admin.token)).json()).items).toEqual([]);
    expect((await patch("/treatments/00000000-0000-0000-0000-000000000000", { name: "x" }, admin.token)).status).toBe(404);
  });

  it("manages medications", async () => {
    const admin = await createAdmin();
    const m = await (await post("/medications", { name: "Ibuprofen", default_dosage: "400mg" }, admin.token)).json();
    expect(m).toMatchObject({ name: "Ibuprofen", default_dosage: "400mg" });
    expect((await post("/medications", { name: "Ibuprofen" }, admin.token)).status).toBe(409);
    const cleared = await (await patch(`/medications/${m.id}`, { default_dosage: null }, admin.token)).json();
    expect(cleared.default_dosage).toBeNull();
    expect((await (await get("/medications", admin.token)).json()).items).toHaveLength(1);
  });
});

describe("dashboard", () => {
  it("summarises today's appointments and counts", async () => {
    const admin = await createAdmin();
    const patient = await (await post("/patients", { name: "Today P", mobile: "+919876543210" }, admin.token)).json();
    const nowIst = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
    const when = `${nowIst}T12:00:00+05:30`;
    const a = await (await post("/appointments", { patient_id: patient.id, scheduled_at: when, duration_minutes: 30 }, admin.token)).json();
    const b = await (await post("/appointments", { patient_id: patient.id, scheduled_at: `${nowIst}T13:00:00+05:30`, duration_minutes: 30 }, admin.token)).json();
    await del(`/appointments/${b.id}`, admin.token);

    const s = await (await get("/dashboard/summary", admin.token)).json();
    expect(s).toMatchObject({ today: nowIst, appointments_today: 1, total_patients: 1, total_staff: 1 });
    expect(s.appointments[0]).toMatchObject({ id: a.id, patient_name: "Today P", scheduled_at: when });
  });
});

describe("inventory add-on", () => {
  it("manages stock and reports low-stock alerts", async () => {
    const admin = await createAdmin();
    const item = await (
      await post("/inventory", { item_name: "Gloves", sku: "GLV-1", stock_quantity: 5, reorder_threshold: 10 }, admin.token)
    ).json();
    expect(item).toMatchObject({ unit: "unit", is_active: true });
    expect((await post("/inventory", { item_name: "X", sku: "GLV-1" }, admin.token)).status).toBe(409);

    expect((await (await get("/inventory/alerts", admin.token)).json()).items).toHaveLength(1);
    await patch(`/inventory/${item.id}`, { stock_quantity: 50 }, admin.token);
    expect((await (await get("/inventory/alerts", admin.token)).json()).items).toHaveLength(0);
    expect((await (await get("/inventory", admin.token)).json()).items).toHaveLength(1);
  });

  it("is not routed when the feature flag is off", async () => {
    const admin = await createAdmin();
    const res = await call("GET", "/inventory", { token: admin.token, env: { INVENTORY_ADDON_ENABLED: "false" } });
    expect(res.status).toBe(404);
  });
});
