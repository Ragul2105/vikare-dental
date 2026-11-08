// WhatsApp flows against a running server whose WATI_API_URL points at a mock that records requests.
//
//   MOCK_LOG=/path/to/log BASE=http://127.0.0.1:8787 ADMIN_PIN=... node scripts/e2e-whatsapp.mjs
//
// Creates appointments, triggers the cron handler (wrangler dev serves it at
// /cdn-cgi/handler/scheduled) and checks what the mock received. Needs a server running in dev mode
// with WATI_API_URL/WATI_API_TOKEN set; production mode would call the URL for real.
import fs from "node:fs";
const BASE = process.env.BASE ?? "http://127.0.0.1:8787";
const API = `${BASE}/api/v1`;
const LOG = process.env.MOCK_LOG;
const ADMIN_PIN = process.env.ADMIN_PIN ?? "1234";
const sent = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
let failed = 0;
const check = (name, cond, extra = "") => {
  console.log(`  ${cond ? "ok  " : "FAIL"} ${name}${cond ? "" : ` ${extra}`}`);
  if (!cond) failed++;
};
const req = async (method, path, token, json) => {
  const r = await fetch(path.startsWith("http") ? path : API + path, { method, headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(json && { "Content-Type": "application/json" }) }, body: json && JSON.stringify(json) });
  const text = await r.text();
  return { status: r.status, data: text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : text };
};
const ist = (d) => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 19) + "+05:30";

fs.rmSync(LOG, { force: true });
const adminId = (await req("GET", "/auth/users")).data.items.find((u) => u.role === "admin").id;
const token = (await req("POST", "/auth/login", null, { user_id: adminId, pin: ADMIN_PIN })).data.access_token;
const tag = Math.random().toString(36).slice(2, 6);
const patient = (await req("POST", "/patients", token, { name: `E2E WA ${tag}`, mobile: "919800000555", whatsapp_enabled: true })).data;
const optedOut = (await req("POST", "/patients", token, { name: `E2E WA Off ${tag}`, mobile: "919800000556", whatsapp_enabled: false })).data;

console.log("== Booking confirmation");
const now = Date.now();
// Far enough away that the reminder window (100-140 min ahead) does not apply yet.
const apptLater = await req("POST", "/appointments", token, { patient_id: patient.id, scheduled_at: ist(new Date(now + 26 * 3600e3)), duration_minutes: 15 });
check("appointment created", apptLater.status === 201, JSON.stringify(apptLater.data));
let msgs = sent();
check("a confirmation was sent to WATI for the booking", msgs.length === 1 && msgs[0].url.includes("/sendSessionMessage/919800000555"), JSON.stringify(msgs));
check("request carries the bearer token and a booking messageText", msgs[0]?.auth === "Bearer tok" && /booked/i.test(msgs[0]?.body?.messageText ?? ""), JSON.stringify(msgs[0]));
const offAppt = await req("POST", "/appointments", token, { patient_id: optedOut.id, scheduled_at: ist(new Date(now + 27 * 3600e3)), duration_minutes: 15 });
const afterBookings = sent().length;
check("opted-out patient (whatsapp_enabled=false) is booked and gets no confirmation", offAppt.status === 201 && afterBookings === 1, `${afterBookings - 1} message(s) sent to an opted-out patient`);

console.log("== Reminder cron (one reminder, about 2 hours before)");
const trigger = async () => (await fetch(`${BASE}/cdn-cgi/handler/scheduled`)).status;
check("scheduled handler runs", (await trigger()) === 200);
await new Promise((r) => setTimeout(r, 2500));
check("nothing is reminded while no appointment is inside the window", sent().length === afterBookings, `${sent().length - afterBookings} unexpected sends`);

const apptSoon = await req("POST", "/appointments", token, { patient_id: patient.id, scheduled_at: ist(new Date(now + 120 * 60e3)), duration_minutes: 15 });
const apptSoonOff = await req("POST", "/appointments", token, { patient_id: optedOut.id, scheduled_at: ist(new Date(now + 125 * 60e3)), duration_minutes: 15 });
const before = sent().length;
await trigger();
await new Promise((r) => setTimeout(r, 2500));
msgs = sent().slice(before).filter((m) => m.body.messageText.includes("reminder"));
check("reminder sent for the appointment ~2 h away", msgs.length === 1 && msgs[0].body.messageText.includes("in 2 hours"), JSON.stringify(msgs.map((m) => m.body.messageText.slice(0, 70))));
check("reminder goes to the right number", msgs[0]?.url.endsWith("/919800000555"), msgs[0]?.url);
check("opted-out patient is not reminded", !sent().slice(before).some((m) => m.url.endsWith("/919800000556") && m.body.messageText.includes("reminder")));
const afterFirst = sent().length;
await trigger();
await new Promise((r) => setTimeout(r, 2500));
check("running the cron again does not send a duplicate", sent().length === afterFirst, `${sent().length - afterFirst} extra sends`);

for (const a of [apptLater.data, offAppt.data, apptSoon.data, apptSoonOff.data]) if (a?.id) await req("DELETE", `/appointments/${a.id}?reason=e2e+cleanup`, token);
console.log(failed ? `\n${failed} FAILED` : "\nAll WhatsApp checks passed");
process.exit(failed ? 1 : 0);
