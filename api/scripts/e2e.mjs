// End-to-end check of every API route against a running server.
//
//   BASE=https://dental-api.<subdomain>.workers.dev ADMIN_PIN=... STAFF_PIN=... node scripts/e2e.mjs
//   (defaults to http://127.0.0.1:8787, the `npm run dev` address)
//   ADMIN_NAME / STAFF_NAME pick the seeded accounts (defaults "Dr. Admin" / "Front Desk").
//
// It uses the seeded "Dr. Admin" and "Front Desk" accounts and creates its own data (names
// prefixed "E2E"). It never deletes anything except what it creates through the API, and
// leaves behind soft-deleted patients, cancelled appointments and E2E master rows.
const BASE = (process.env.BASE ?? "http://127.0.0.1:8787").replace(/\/$/, "");
const API = `${BASE}/api/v1`;
const ADMIN_PIN = process.env.ADMIN_PIN ?? "1234"; // PINs are exactly 4 digits
// The seeded accounts, picked by name so extra users in the database don't change which one is used.
const ADMIN_NAME = process.env.ADMIN_NAME ?? "Dr. Admin";
const STAFF_NAME = process.env.STAFF_NAME ?? "Front Desk";
const STAFF_PIN = process.env.STAFF_PIN ?? "5678";
const RUN = Math.random().toString(36).slice(2, 7);
const SKIP_FILES = process.env.SKIP_FILES === "1"; // when R2 isn't available yet

const calls = []; // { label, status, ms }
const results = []; // { group, name, ok, error }
let group = "";

const JPEG = Uint8Array.from(
  atob("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA="),
  (c) => c.charCodeAt(0),
);

// A 1x1 PNG standing in for a drawn signature; every new visit needs a signed consent form.
const SIGNATURE_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const CONSENT = {
  language: "en",
  doctor_name: ADMIN_NAME,
  procedures: "e2e procedure",
  signer_name: "E2E Patient",
  patient_signature: SIGNATURE_PNG,
  dentist_name: ADMIN_NAME,
  dentist_signature: SIGNATURE_PNG,
};

async function call(method, path, { token, json, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body;
  if (json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(json);
  } else if (form) body = form;
  const t = performance.now();
  const res = await fetch(path.startsWith("http") ? path : API + path, { method, headers, body });
  const buf = await res.arrayBuffer();
  const ms = performance.now() - t;
  const ct = res.headers.get("content-type") ?? "";
  let data = null;
  if (ct.includes("json")) data = JSON.parse(new TextDecoder().decode(buf));
  const label = `${method} ${path.replace(/^https?:\/\/[^/]+\/api\/v1/, "").split("?")[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ":id").replace(/(assets\/).*/, "$1:key")}`;
  calls.push({ label, status: res.status, ms });
  return { status: res.status, data, ms, headers: res.headers, bytes: new Uint8Array(buf) };
}

class Fail extends Error {}
const eq = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Fail(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};
const ok = (cond, what) => {
  if (!cond) throw new Fail(what);
};

async function step(name, fn) {
  try {
    await fn();
    results.push({ group, name, ok: true });
  } catch (err) {
    results.push({ group, name, ok: false, error: err instanceof Fail ? err.message : `${err?.name}: ${err?.message}` });
  }
}
const section = (name) => (group = name);

const login = async (userId, pin) => call("POST", "/auth/login", { json: { user_id: userId, pin } });
const day = (offsetDays) => new Date(Date.now() + 5.5 * 3600e3 + offsetDays * 86400e3).toISOString().slice(0, 10);
const FAR = day(400 + Math.floor(Math.random() * 300)); // far-future date so reruns don't clash

// ---------------------------------------------------------------------------------------------
section("Platform");
let adminId, staffId, admin, staff, adminTokens;
await step("GET /health reports the database as connected", async () => {
  const r = await call("GET", "/health");
  eq(r.status, 200, "status");
  eq(r.data, { status: "ok", database: "connected" }, "body");
});
await step("unknown route returns the JSON 404 shape", async () => {
  const r = await call("GET", "/does-not-exist");
  eq(r.status, 404, "status");
  eq(r.data.error_code, "HTTP_ERROR", "error_code");
});
await step("every response carries an X-Request-ID", async () => {
  ok((await call("GET", "/health")).headers.get("x-request-id"), "missing header");
});

section("Auth");
await step("GET /auth/users lists active users without secrets", async () => {
  const r = await call("GET", "/auth/users");
  eq(r.status, 200, "status");
  const users = r.data.items;
  ok(users.length >= 2, "expected the seeded users");
  ok(users.every((u) => Object.keys(u).sort().join() === "id,name,role"), "unexpected user fields");
  const byName = (name) => {
    const u = users.find((x) => x.name === name);
    ok(u, `seeded user "${name}" not found (set ADMIN_NAME / STAFF_NAME)`);
    return u.id;
  };
  adminId = byName(ADMIN_NAME);
  staffId = byName(STAFF_NAME);
});
await step("login with a wrong PIN is 401", async () => eq((await login(adminId, "0000")).status, 401, "status"));
await step("login with a malformed PIN is 422 VALIDATION_ERROR", async () => {
  const r = await login(adminId, "12");
  eq(r.status, 422, "status");
  eq(r.data.error_code, "VALIDATION_ERROR", "error_code");
});
await step("admin login returns access and refresh tokens", async () => {
  const r = await login(adminId, ADMIN_PIN);
  eq(r.status, 200, "status");
  eq(r.data.token_type, "bearer", "token_type");
  adminTokens = r.data;
  admin = r.data.access_token;
});
await step("staff login works", async () => {
  const r = await login(staffId, STAFF_PIN);
  eq(r.status, 200, "status");
  staff = r.data.access_token;
});
await step("protected route without a token is 401", async () => eq((await call("GET", "/patients")).status, 401, "status"));
await step("protected route with a garbage token is 401", async () => eq((await call("GET", "/patients", { token: "x.y.z" })).status, 401, "status"));
await step("POST /auth/refresh issues new tokens", async () => {
  const r = await call("POST", "/auth/refresh", { json: { refresh_token: adminTokens.refresh_token } });
  eq(r.status, 200, "status");
  ok(r.data.access_token, "no access token");
});
await step("an access token is refused as a refresh token", async () => {
  eq((await call("POST", "/auth/refresh", { json: { refresh_token: adminTokens.access_token } })).status, 401, "status");
});
await step("POST /auth/logout is 204", async () => eq((await call("POST", "/auth/logout", { token: admin })).status, 204, "status"));

section("Staff & lockout");
let nurseId;
const nurseName = `E2E Nurse ${RUN}`;
await step("POST /staff creates a staff member with profile fields", async () => {
  const r = await call("POST", "/staff", { token: admin, json: { name: nurseName, role: "staff", pin: "4321", email: "nurse@e2e.test", mobile: "+919800000077", job_title: "Nurse", schedule: "Mon-Fri" } });
  eq(r.status, 201, "status");
  eq([r.data.email, r.data.mobile, r.data.job_title, r.data.schedule], ["nurse@e2e.test", "+919800000077", "Nurse", "Mon-Fri"], "profile");
  ok(!("pin_hash" in r.data) && !("pin" in r.data), "PIN material leaked");
  nurseId = r.data.id;
});
await step("duplicate staff name is 409", async () => eq((await call("POST", "/staff", { token: admin, json: { name: nurseName, role: "staff", pin: "4321" } })).status, 409, "status"));
await step("invalid role, PIN (must be exactly 4 digits) and mobile are 422", async () => {
  eq((await call("POST", "/staff", { token: admin, json: { name: "x", role: "owner", pin: "1234" } })).status, 422, "role");
  for (const pin of ["12ab", "123", "12345"]) eq((await call("POST", "/staff", { token: admin, json: { name: "x", role: "staff", pin } })).status, 422, `pin ${pin}`);
  eq((await call("POST", "/staff", { token: admin, json: { name: "x", role: "staff", pin: "1234", mobile: "abc" } })).status, 422, "mobile");
});
await step("GET /staff lists everyone (admin only)", async () => {
  const r = await call("GET", "/staff", { token: admin });
  eq(r.status, 200, "status");
  ok(r.data.items.some((s) => s.id === nurseId), "new member missing");
});
await step("staff role is forbidden from /staff, /activity-logs", async () => {
  eq((await call("GET", "/staff", { token: staff })).status, 403, "/staff");
  eq((await call("GET", "/activity-logs", { token: staff })).status, 403, "/activity-logs");
});
await step("PATCH /staff/:id renames; clashing name is 409", async () => {
  const r = await call("PATCH", `/staff/${nurseId}`, { token: admin, json: { name: `${nurseName} B` } });
  eq(r.status, 200, "status");
  eq(r.data.name, `${nurseName} B`, "name");
  eq((await call("PATCH", `/staff/${nurseId}`, { token: admin, json: { job_title: "Head nurse" } })).data.email, "nurse@e2e.test", "partial update keeps other profile fields");
  eq((await call("PATCH", `/staff/${nurseId}`, { token: admin, json: { name: "Dr. Admin" } })).status, 409, "duplicate");
});
await step("5 wrong PINs lock the account (429 ACCOUNT_LOCKED), even for the right PIN", async () => {
  for (let i = 0; i < 5; i++) eq((await login(nurseId, "9999")).status, 401, `attempt ${i + 1}`);
  const r = await login(nurseId, "4321");
  eq(r.status, 429, "status");
  eq(r.data.error_code, "ACCOUNT_LOCKED", "error_code");
});
await step("admin PIN reset unlocks and replaces the PIN", async () => {
  eq((await call("POST", `/staff/${nurseId}/reset-pin`, { token: admin, json: { new_pin: "8765" } })).status, 200, "reset");
  eq((await login(nurseId, "4321")).status, 401, "old PIN");
  eq((await login(nurseId, "8765")).status, 200, "new PIN");
});
await step("DELETE /staff/:id deactivates; login is refused afterwards", async () => {
  eq((await call("DELETE", `/staff/${nurseId}`, { token: admin })).status, 200, "deactivate");
  eq((await login(nurseId, "8765")).status, 401, "login");
});

section("Masters");
let treatmentId, medicationId, treatment2Id;
const tName = `E2E Treatment ${RUN}`;
const mName = `E2E Medication ${RUN}`;
await step("POST /treatments (admin) creates; staff is 403; duplicate is 409", async () => {
  eq((await call("POST", "/treatments", { token: staff, json: { name: tName } })).status, 403, "staff");
  const r = await call("POST", "/treatments", { token: admin, json: { name: tName, description: "e2e" } });
  eq(r.status, 201, "create");
  treatmentId = r.data.id;
  eq((await call("POST", "/treatments", { token: admin, json: { name: tName } })).status, 409, "duplicate");
  treatment2Id = (await call("POST", "/treatments", { token: admin, json: { name: `${tName} 2` } })).data.id;
});
await step("GET /treatments lists active ones (any role)", async () => {
  const r = await call("GET", "/treatments", { token: staff });
  eq(r.status, 200, "status");
  ok(r.data.items.some((t) => t.id === treatmentId), "missing");
});
await step("PATCH /treatments/:id edits; deactivated rows leave the list", async () => {
  eq((await call("PATCH", `/treatments/${treatmentId}`, { token: admin, json: { description: "changed" } })).data.description, "changed", "edit");
  await call("PATCH", `/treatments/${treatment2Id}`, { token: admin, json: { is_active: false } });
  const list = (await call("GET", "/treatments", { token: admin })).data.items;
  ok(!list.some((t) => t.id === treatment2Id), "inactive still listed");
  eq((await call("PATCH", "/treatments/00000000-0000-0000-0000-000000000000", { token: admin, json: { name: "x" } })).status, 404, "unknown id");
});
await step("medications: create, duplicate 409, list, patch (clear dosage), staff 403", async () => {
  eq((await call("POST", "/medications", { token: staff, json: { name: mName } })).status, 403, "staff");
  const r = await call("POST", "/medications", { token: admin, json: { name: mName, default_dosage: "500mg" } });
  eq(r.status, 201, "create");
  medicationId = r.data.id;
  eq((await call("POST", "/medications", { token: admin, json: { name: mName } })).status, 409, "duplicate");
  ok((await call("GET", "/medications", { token: staff })).data.items.some((m) => m.id === medicationId), "list");
  eq((await call("PATCH", `/medications/${medicationId}`, { token: admin, json: { default_dosage: null } })).data.default_dosage, null, "clear");
});

section("Patients");
let patientId, patient2Id, patientUid;
await step("POST /patients creates with a PAT-###### uid", async () => {
  const r = await call("POST", "/patients", { token: staff, json: { name: `E2E Patient ${RUN}`, mobile: "+919800000001", age: 34, gender: "Female", allergies: "penicillin" } });
  eq(r.status, 201, "status");
  ok(/^PAT-\d{6}$/.test(r.data.patient_uid), `uid ${r.data.patient_uid}`);
  eq(r.data.whatsapp_enabled, true, "default whatsapp");
  patientId = r.data.id;
  patientUid = r.data.patient_uid;
});
await step("concurrent creates get distinct uids", async () => {
  const rs = await Promise.all([1, 2, 3, 4, 5].map((i) => call("POST", "/patients", { token: admin, json: { name: `E2E Concurrent ${RUN} ${i}`, mobile: `98000001${i}0` } })));
  eq(new Set(rs.map((r) => r.status)), new Set([201]), "statuses");
  eq(new Set(rs.map((r) => r.data.patient_uid)).size, 5, "distinct uids");
  patient2Id = rs[0].data.id;
});
await step("invalid patient bodies are 422", async () => {
  for (const bad of [{ mobile: "123" }, { gender: "x" }, { age: 0 }, { name: "" }]) {
    eq((await call("POST", "/patients", { token: admin, json: { name: "E2E Bad", mobile: "+919800000009", ...bad } })).status, 422, JSON.stringify(bad));
  }
});
await step("GET /patients searches by name, uid, mobile and paginates", async () => {
  const byName = await call("GET", `/patients?search=${encodeURIComponent(`E2E Patient ${RUN}`)}`, { token: admin });
  eq(byName.data.total, 1, "name");
  eq((await call("GET", `/patients?search=${patientUid}`, { token: admin })).data.items[0]?.id, patientId, "uid");
  eq((await call("GET", "/patients?search=%2B919800000001", { token: admin })).data.items.some((p) => p.id === patientId), true, "mobile");
  const page = await call("GET", "/patients?page=1&page_size=2", { token: admin });
  eq(page.data.items.length, 2, "page size");
  eq([page.data.page, page.data.page_size], [1, 2], "page meta");
  eq((await call("GET", "/patients?search=%25", { token: admin })).data.total, 0, "wildcards are literal");
});
await step("clinical fields default empty, round-trip, and NOT NULL ones ignore explicit null", async () => {
  const p = (await call("GET", `/patients/${patientId}`, { token: admin })).data;
  eq([p.clinical_flags, p.was_hospitalized, p.blood_type], [[], false, null], "defaults");
  const u = await call("PATCH", `/patients/${patientId}`, { token: admin, json: { blood_type: "O+", clinical_flags: ["diabetic"], was_hospitalized: true, hospitalization_date: "2024-03-01", hospitalization_reason: "Appendectomy", current_medications: "Metformin", past_dental_history: "Braces" } });
  eq(u.status, 200, "patch");
  eq([u.data.blood_type, u.data.clinical_flags, u.data.hospitalization_date, u.data.current_medications], ["O+", ["diabetic"], "2024-03-01", "Metformin"], "values");
  const again = await call("PATCH", `/patients/${patientId}`, { token: admin, json: { clinical_flags: null, was_hospitalized: null } });
  eq([again.data.clinical_flags, again.data.was_hospitalized], [["diabetic"], true], "null leaves unchanged");
});
await step("GET /patients/:id and PATCH (null clears a field)", async () => {
  eq((await call("GET", `/patients/${patientId}`, { token: admin })).data.name, `E2E Patient ${RUN}`, "get");
  const r = await call("PATCH", `/patients/${patientId}`, { token: staff, json: { allergies: null, name: `E2E Patient ${RUN}` } });
  eq(r.status, 200, "patch");
  eq(r.data.allergies, null, "cleared");
  eq(r.data.age, 34, "untouched field kept");
});
await step("malformed id is 422, unknown id is 404", async () => {
  eq((await call("GET", "/patients/not-a-uuid", { token: admin })).status, 422, "malformed");
  eq((await call("GET", "/patients/00000000-0000-0000-0000-000000000000", { token: admin })).status, 404, "unknown");
});

section("Appointments");
let apptId, apptBId;
const at = (hhmm, date = FAR) => `${date}T${hhmm}:00+05:30`;
await step("POST /appointments returns patient_name and an IST timestamp", async () => {
  const r = await call("POST", "/appointments", { token: staff, json: { patient_id: patientId, scheduled_at: at("10:00"), duration_minutes: 30, reason: "Consult" } });
  eq(r.status, 201, "status");
  eq(r.data.patient_name, `E2E Patient ${RUN}`, "patient_name");
  eq(r.data.scheduled_at, at("10:00"), "scheduled_at");
  eq(r.data.status, "scheduled", "status field");
  apptId = r.data.id;
});
await step("overlapping slot is 409 APPOINTMENT_CONFLICT with the clashing id", async () => {
  const r = await call("POST", "/appointments", { token: staff, json: { patient_id: patientId, scheduled_at: at("10:15"), duration_minutes: 30 } });
  eq(r.status, 409, "status");
  eq(r.data.error_code, "APPOINTMENT_CONFLICT", "error_code");
  eq(r.data.details.conflicting_appointment_id, apptId, "conflicting id");
});
await step("back-to-back slots are allowed", async () => {
  const r = await call("POST", "/appointments", { token: staff, json: { patient_id: patientId, scheduled_at: at("10:30"), duration_minutes: 30 } });
  eq(r.status, 201, "status");
  apptBId = r.data.id;
});
await step("timestamps without an offset are treated as India time; UTC is normalised", async () => {
  const naive = await call("POST", "/appointments", { token: staff, json: { patient_id: patientId, scheduled_at: `${FAR}T12:00:00`, duration_minutes: 15 } });
  eq(naive.data.scheduled_at, at("12:00"), "naive");
  const utc = await call("POST", "/appointments", { token: staff, json: { patient_id: patientId, scheduled_at: `${FAR}T08:30:00Z`, duration_minutes: 15 } });
  eq(utc.data.scheduled_at, at("14:00"), "utc");
});
await step("GET /appointments?date&range=day uses India day boundaries", async () => {
  await call("POST", "/appointments", { token: staff, json: { patient_id: patientId, scheduled_at: at("00:10", day(399)), duration_minutes: 10 } });
  const r = await call("GET", `/appointments?date=${FAR}&range=day`, { token: staff });
  eq(r.status, 200, "status");
  eq([r.data.range, r.data.date], ["day", FAR], "meta");
  ok(r.data.items.length >= 4, `items ${r.data.items.length}`);
  ok(r.data.items.every((a) => a.scheduled_at.startsWith(FAR)), "an item from another day leaked in");
  const sorted = [...r.data.items].sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
  eq(r.data.items.map((a) => a.id), sorted.map((a) => a.id), "ordered by time");
});
await step("range=week returns seven days", async () => {
  const r = await call("GET", `/appointments?date=${FAR}&range=week`, { token: staff });
  eq(r.status, 200, "status");
  ok(r.data.items.length >= 4, "items");
});
await step("GET /appointments/:id and PATCH keep patient_name", async () => {
  eq((await call("GET", `/appointments/${apptId}`, { token: staff })).data.patient_name, `E2E Patient ${RUN}`, "get");
  const r = await call("PATCH", `/appointments/${apptId}`, { token: staff, json: { reason: "Follow up", duration_minutes: 20 } });
  eq([r.status, r.data.reason, r.data.duration_minutes, r.data.patient_name], [200, "Follow up", 20, `E2E Patient ${RUN}`], "patch");
});
await step("rescheduling into another appointment is 409; into free time is fine", async () => {
  eq((await call("PATCH", `/appointments/${apptBId}`, { token: staff, json: { scheduled_at: at("10:10") } })).status, 409, "clash");
  eq((await call("PATCH", `/appointments/${apptBId}`, { token: staff, json: { scheduled_at: at("16:00") } })).status, 200, "free");
});
await step("status machine: forward moves ok, backwards is 422", async () => {
  eq((await call("PATCH", `/appointments/${apptBId}`, { token: staff, json: { status: "in_progress" } })).status, 200, "in_progress");
  eq((await call("PATCH", `/appointments/${apptBId}`, { token: staff, json: { status: "completed" } })).status, 200, "completed");
  const back = await call("PATCH", `/appointments/${apptBId}`, { token: staff, json: { status: "in_progress" } });
  eq(back.status, 422, "backwards");
  ok(back.data.message.includes("completed -> in_progress"), back.data.message);
  eq((await call("PATCH", `/appointments/${apptBId}`, { token: staff, json: { status: "bogus" } })).status, 422, "bogus");
});
await step("DELETE /appointments/:id cancels with a reason, freeing the slot", async () => {
  const r = await call("DELETE", `/appointments/${apptId}?reason=patient+unwell`, { token: staff });
  eq([r.status, r.data.message], [200, "Appointment cancelled successfully"], "cancel");
  const a = (await call("GET", `/appointments/${apptId}`, { token: staff })).data;
  eq(a.status, "cancelled", "status");
  ok(a.notes.includes("Cancelled: patient unwell"), a.notes);
  eq((await call("POST", "/appointments", { token: staff, json: { patient_id: patientId, scheduled_at: at("10:00"), duration_minutes: 30 } })).status, 201, "slot reusable");
});
await step("assigned practitioner: name returned; unknown practitioner is 404", async () => {
  const r = await call("POST", "/appointments", { token: staff, json: { patient_id: patientId, scheduled_at: at("20:00"), duration_minutes: 20, assigned_practitioner_id: adminId } });
  eq(r.status, 201, "status");
  eq([r.data.assigned_practitioner_id, r.data.practitioner_name], [adminId, "Dr. Admin"], "practitioner");
  eq((await call("POST", "/appointments", { token: staff, json: { patient_id: patientId, scheduled_at: at("21:00"), duration_minutes: 20, assigned_practitioner_id: "00000000-0000-0000-0000-000000000000" } })).status, 404, "unknown");
});
await step("appointments whose end time has passed auto-complete on read; moving one reopens it", async () => {
  const pastDay = new Date(Date.UTC(2001, 0, 1) + Math.floor(Math.random() * 3000) * 86400e3).toISOString().slice(0, 10);
  const made = await call("POST", "/appointments", { token: staff, json: { patient_id: patientId, scheduled_at: at("10:00", pastDay), duration_minutes: 30 } });
  eq(made.data.status, "scheduled", "creating does not auto-complete");
  eq((await call("GET", `/appointments/${made.data.id}`, { token: staff })).data.status, "completed", "after read");
  const moved = await call("PATCH", `/appointments/${made.data.id}`, { token: staff, json: { scheduled_at: at("22:00") } });
  eq([moved.status, moved.data.status], [200, "scheduled"], "reopened");
});
await step("unknown patient 404, bad duration 422, bad timestamp 422", async () => {
  eq((await call("POST", "/appointments", { token: staff, json: { patient_id: "00000000-0000-0000-0000-000000000000", scheduled_at: at("09:00"), duration_minutes: 30 } })).status, 404, "unknown patient");
  eq((await call("POST", "/appointments", { token: staff, json: { patient_id: patientId, scheduled_at: at("09:00"), duration_minutes: 3 } })).status, 422, "duration");
  eq((await call("POST", "/appointments", { token: staff, json: { patient_id: patientId, scheduled_at: "garbage", duration_minutes: 30 } })).status, 422, "timestamp");
});

section("Visits");
let visitId, scheduledApptId;
await step("POST /visits creates with treatments and medications", async () => {
  const r = await call("POST", "/visits", { token: staff, json: { consent: CONSENT, patient_id: patientId, visit_date: FAR, diagnosis: "Caries", notes: "e2e", treatment_ids: [treatmentId], medication_items: [{ medication_id: medicationId, dosage: "1-0-1", quantity: 10 }] } });
  eq(r.status, 201, "status");
  eq(r.data.treatments.map((t) => t.treatment_name), [tName], "treatments");
  eq(r.data.medications.map((m) => [m.medication_name, m.dosage, m.quantity]), [[mName, "1-0-1", 10]], "medications");
  eq(r.data.photos, [], "photos");
  visitId = r.data.id;
});
await step("visit follow-up fields store and update independently", async () => {
  const v = await call("POST", "/visits", { token: staff, json: { consent: CONSENT, patient_id: patientId, visit_date: FAR, follow_up_required: true, follow_up_date: day(410), follow_up_notes: "Recheck" } });
  eq([v.status, v.data.follow_up_required, v.data.follow_up_date, v.data.follow_up_notes], [201, true, day(410), "Recheck"], "create");
  const u = await call("PATCH", `/visits/${v.data.id}`, { token: staff, json: { follow_up_required: false } });
  eq([u.data.follow_up_required, u.data.follow_up_date], [false, day(410)], "update");
  eq((await call("POST", "/visits", { token: staff, json: { consent: CONSENT, patient_id: patientId, visit_date: FAR } })).data.follow_up_required, false, "default");
});
await step("a visit linked to a scheduled appointment completes it", async () => {
  const a = await call("POST", "/appointments", { token: staff, json: { patient_id: patientId, scheduled_at: at("18:00"), duration_minutes: 30 } });
  scheduledApptId = a.data.id;
  eq((await call("POST", "/visits", { token: staff, json: { consent: CONSENT, patient_id: patientId, appointment_id: scheduledApptId, visit_date: FAR } })).status, 201, "visit");
  eq((await call("GET", `/appointments/${scheduledApptId}`, { token: staff })).data.status, "completed", "appointment");
});
await step("an appointment of another patient is refused (409)", async () => {
  const a = await call("POST", "/appointments", { token: staff, json: { patient_id: patient2Id, scheduled_at: at("19:00"), duration_minutes: 30 } });
  eq((await call("POST", "/visits", { token: staff, json: { consent: CONSENT, patient_id: patientId, appointment_id: a.data.id, visit_date: FAR } })).status, 409, "status");
});
await step("unknown treatment id is 404 and nothing is saved", async () => {
  const before = (await call("GET", `/patients/${patient2Id}/visits`, { token: staff })).data.length;
  const r = await call("POST", "/visits", { token: staff, json: { consent: CONSENT, patient_id: patient2Id, visit_date: FAR, treatment_ids: ["00000000-0000-0000-0000-000000000000"] } });
  eq(r.status, 404, "status");
  eq((await call("GET", `/patients/${patient2Id}/visits`, { token: staff })).data.length, before, "rolled back");
});
await step("GET /visits/:id, PATCH replaces lists, omitted lists are kept", async () => {
  eq((await call("GET", `/visits/${visitId}`, { token: staff })).data.diagnosis, "Caries", "get");
  const keep = await call("PATCH", `/visits/${visitId}`, { token: staff, json: { notes: "updated" } });
  eq([keep.data.notes, keep.data.treatments.length, keep.data.medications.length], ["updated", 1, 1], "kept");
  const clear = await call("PATCH", `/visits/${visitId}`, { token: staff, json: { medication_items: [] } });
  eq([clear.data.medications.length, clear.data.treatments.length], [0, 1], "cleared meds only");
  await call("PATCH", `/visits/${visitId}`, { token: staff, json: { medication_items: [{ medication_id: medicationId, dosage: "1-0-1", quantity: 10 }] } });
  eq((await call("GET", "/visits/00000000-0000-0000-0000-000000000000", { token: staff })).status, 404, "unknown");
});
await step("patient detail and list report last_visit_date and doctor_name", async () => {
  const d = (await call("GET", `/patients/${patientId}`, { token: staff })).data;
  eq([d.last_visit_date, d.doctor_name], [FAR, "Front Desk"], "detail");
  const l = (await call("GET", `/patients?search=${patientUid}`, { token: staff })).data.items[0];
  eq([l.last_visit_date, l.doctor_name], [FAR, "Front Desk"], "list");
});
await step("GET /patients/:id/visits lists newest first", async () => {
  const r = await call("GET", `/patients/${patientId}/visits`, { token: staff });
  eq(r.status, 200, "status");
  ok(r.data.length >= 2, "visits");
});

section("Photos & prescriptions");
let photo;
if (SKIP_FILES) {
  results.push({ group, name: "SKIPPED (SKIP_FILES=1): photo upload, signed URLs, PDF generation", ok: null });
} else {
  await step("POST /visits/:id/photos stores a photo (multipart) and returns a signed URL", async () => {
    const form = new FormData();
    form.append("files", new File([JPEG], "e2e.jpg", { type: "image/jpeg" }));
    form.append("captions", "before");
    const r = await call("POST", `/visits/${visitId}/photos`, { token: staff, form });
    eq(r.status, 201, `status (${JSON.stringify(r.data)})`);
    photo = r.data[0];
    ok(/\/api\/v1\/assets\/visit-photos\/.+\.jpg\?exp=\d+&sig=[0-9a-f]{64}$/.test(photo.photo_url), photo.photo_url);
    eq(photo.caption, "before", "caption");
  });
  await step("the photo shows up on the visit", async () => {
    eq((await call("GET", `/visits/${visitId}`, { token: staff })).data.photos.length, 1, "count");
  });
  await step("the signed URL serves the image without a token; tampering is 404", async () => {
    const r = await call("GET", BASE + photo.photo_url);
    eq([r.status, r.headers.get("content-type")], [200, "image/jpeg"], "fetch");
    eq(r.bytes.length, JPEG.length, "bytes");
    eq((await call("GET", BASE + photo.photo_url.replace(/sig=./, "sig=0"))).status, 404, "bad sig");
    eq((await call("GET", BASE + photo.photo_url.replace("visit-photos", "prescriptions"))).status, 404, "other key");
    eq((await call("GET", BASE + photo.photo_url.replace(/exp=\d+/, "exp=1000"))).status, 404, "expired");
  });
  await step("non-image and >10 files are 400", async () => {
    const bad = new FormData();
    bad.append("files", new File(["%PDF"], "x.pdf", { type: "application/pdf" }));
    eq((await call("POST", `/visits/${visitId}/photos`, { token: staff, form: bad })).status, 400, "type");
    const many = new FormData();
    for (let i = 0; i < 11; i++) many.append("files", new File([JPEG], "a.jpg", { type: "image/jpeg" }));
    eq((await call("POST", `/visits/${visitId}/photos`, { token: staff, form: many })).status, 400, "count");
  });
  await step("prescription: absent 404, POST generates (201, idempotent), GET returns it", async () => {
    eq((await call("GET", `/visits/${visitId}/prescription`, { token: staff })).status, 404, "before");
    const a = await call("POST", `/visits/${visitId}/prescription`, { token: staff });
    eq(a.status, 201, `generate (${JSON.stringify(a.data)})`);
    const b = await call("POST", `/visits/${visitId}/prescription`, { token: staff });
    eq(b.data.id, a.data.id, "idempotent");
    eq((await call("GET", `/visits/${visitId}/prescription`, { token: staff })).data.id, a.data.id, "get");
    const pdf = await call("GET", BASE + a.data.pdf_url);
    eq([pdf.status, pdf.headers.get("content-type")], [200, "application/pdf"], "pdf fetch");
    eq(new TextDecoder().decode(pdf.bytes.slice(0, 5)), "%PDF-", "pdf magic");
  });
  await step("DELETE /visits/:id/photos/:photoId is 204, then 404", async () => {
    eq((await call("DELETE", `/visits/${visitId}/photos/${photo.id}`, { token: staff })).status, 204, "delete");
    eq((await call("DELETE", `/visits/${visitId}/photos/${photo.id}`, { token: staff })).status, 404, "again");
    eq((await call("GET", BASE + photo.photo_url)).status, 404, "object gone");
  });
}
await step("prescription for an unknown visit is 404", async () => {
  eq((await call("POST", "/visits/00000000-0000-0000-0000-000000000000/prescription", { token: staff })).status, 404, "status");
});

section("Dashboard, logs, delete");
await step("GET /dashboard/summary counts today's appointments", async () => {
  const today = day(0);
  // A random slot (retrying on conflict) so an appointment left by an interrupted earlier run can't block this one.
  let a;
  for (let attempt = 0; attempt < 8; attempt++) {
    const minuteOfDay = 5 * Math.floor(Math.random() * 280); // 00:00-23:15 in 5-minute steps
    const hh = String(Math.floor(minuteOfDay / 60)).padStart(2, "0");
    const mm = String(minuteOfDay % 60).padStart(2, "0");
    a = await call("POST", "/appointments", { token: staff, json: { patient_id: patientId, scheduled_at: `${today}T${hh}:${mm}:00+05:30`, duration_minutes: 5 } });
    if (a.status !== 409) break;
  }
  try {
    eq(a.status, 201, `creating today's appointment (${JSON.stringify(a.data)})`);
    const r = await call("GET", "/dashboard/summary", { token: staff });
    eq(r.status, 200, "status");
    eq(r.data.today, today, "today");
    ok(r.data.total_patients >= 6 && r.data.total_staff >= 2, "counts");
    ok(r.data.appointments.some((x) => x.id === a.data.id && x.patient_name === `E2E Patient ${RUN}`), "today's appointment missing");
    ok(Number.isInteger(r.data.completed_today), "completed_today");
    ok(r.data.new_patients_this_month >= 6, `new_patients_this_month ${r.data.new_patients_this_month}`);
    // Only the top 5 are returned and ties sort by name, so on a database with many one-off treatments
    // ours may not appear. It must either be listed, or the list must be full of treatments used at least as often.
    const top = r.data.top_treatments;
    ok(Array.isArray(top) && top.length <= 5, "top_treatments shape");
    ok(top.every((t, i) => i === 0 || top[i - 1].count >= t.count), "top_treatments should be sorted by count, descending");
    ok(top.some((t) => t.name === tName) || (top.length === 5 && top[4].count >= 1), "the treatment used in the e2e visit is neither listed nor outranked");
    eq(r.data.appointment_trend.length, 6, "trend months");
    ok(r.data.appointment_trend.every((m) => typeof m.month === "string" && Number.isInteger(m.count)), "trend shape");
  } finally {
    // Free the slot even if an assertion above failed.
    if (a.data?.id) await call("DELETE", `/appointments/${a.data.id}?reason=e2e+cleanup`, { token: staff });
  }
});
await step("GET /activity-logs records mutations and paginates", async () => {
  const r = await call("GET", "/activity-logs?page=1&page_size=5", { token: admin });
  eq(r.status, 200, "status");
  eq(r.data.items.length, 5, "page size");
  ok(r.data.total > 20, `total ${r.data.total}`);
  ok(r.data.items.every((l) => l.action && l.entity_type), "fields");
  ok(r.data.items.some((l) => l.user_id), "user ids recorded");
});
await step("DELETE /patients/:id: staff 403, no reason 422, admin 200, then hidden", async () => {
  eq((await call("DELETE", `/patients/${patient2Id}?reason=duplicate+record`, { token: staff })).status, 403, "staff");
  eq((await call("DELETE", `/patients/${patient2Id}`, { token: admin })).status, 422, "no reason");
  eq((await call("DELETE", `/patients/${patient2Id}?reason=duplicate+record`, { token: admin })).status, 200, "admin");
  eq((await call("GET", `/patients/${patient2Id}`, { token: admin })).status, 404, "hidden");
});

section("Inventory add-on");
let itemId;
const probe = await call("GET", "/inventory", { token: admin });
if (probe.status === 404) {
  results.push({ group, name: "SKIPPED: INVENTORY_ADDON_ENABLED is off on this server (returns 404)", ok: null });
} else {
  await step("staff is 403; admin creates, lists, duplicate SKU is 409", async () => {
    eq((await call("GET", "/inventory", { token: staff })).status, 403, "staff");
    const r = await call("POST", "/inventory", { token: admin, json: { item_name: `E2E Gloves ${RUN}`, sku: `E2E-${RUN}`, stock_quantity: 5, reorder_threshold: 10 } });
    eq(r.status, 201, "create");
    itemId = r.data.id;
    eq((await call("POST", "/inventory", { token: admin, json: { item_name: "x", sku: `E2E-${RUN}` } })).status, 409, "duplicate");
    ok((await call("GET", "/inventory", { token: admin })).data.items.some((i) => i.id === itemId), "list");
  });
  await step("GET /inventory/alerts shows low stock until restocked (PATCH)", async () => {
    ok((await call("GET", "/inventory/alerts", { token: admin })).data.items.some((i) => i.id === itemId), "low");
    eq((await call("PATCH", `/inventory/${itemId}`, { token: admin, json: { stock_quantity: 50 } })).data.stock_quantity, 50, "patch");
    ok(!(await call("GET", "/inventory/alerts", { token: admin })).data.items.some((i) => i.id === itemId), "restocked");
  });
}

// ---------------------------------------------------------------------------------------------
const pad = (s, n) => String(s).padEnd(n);
let pass = 0, fail = 0, skipped = 0;
let last = "";
for (const r of results) {
  if (r.group !== last) console.log(`\n== ${r.group}`), (last = r.group);
  if (r.ok === null) (skipped++, console.log(`  -  ${r.name}`));
  else if (r.ok) (pass++, console.log(`  ok ${r.name}`));
  else (fail++, console.log(`  FAIL ${r.name}\n       ${r.error}`));
}
const pct = (arr, p) => arr.slice().sort((a, b) => a - b)[Math.min(arr.length - 1, Math.floor((p / 100) * arr.length))];
const byLabel = new Map();
for (const c of calls) (byLabel.get(c.label) ?? byLabel.set(c.label, []).get(c.label)).push(c);
console.log(`\n== Endpoints exercised (${byLabel.size}) with latency from this machine`);
for (const [label, cs] of [...byLabel].sort()) {
  const ms = cs.map((c) => c.ms);
  console.log(`  ${pad(label, 46)} n=${pad(cs.length, 3)} p50=${pad(pct(ms, 50).toFixed(0), 5)} max=${pad(Math.max(...ms).toFixed(0), 5)} statuses=${[...new Set(cs.map((c) => c.status))].join(",")}`);
}
const all = calls.map((c) => c.ms);
console.log(`\n${calls.length} requests, p50 ${pct(all, 50).toFixed(0)} ms, p95 ${pct(all, 95).toFixed(0)} ms, max ${Math.max(...all).toFixed(0)} ms`);
console.log(`\nRESULT: ${pass} passed, ${fail} failed, ${skipped} skipped`);
process.exit(fail ? 1 : 0);
