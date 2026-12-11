import { sql } from "drizzle-orm";
import { beforeEach } from "vitest";
import { createApp } from "../src/app";
import { createDb } from "../src/db/client";
import { users } from "../src/db/schema";
import type { Bindings } from "../src/env";
import { createToken, hashPin } from "../src/lib/security";
import { TEST_DATABASE_URL } from "./global-setup";

/** Minimal in-memory stand-in for an R2 bucket. */
export class FakeBucket {
  objects = new Map<string, { data: Uint8Array; contentType?: string }>();

  async put(key: string, data: ArrayBuffer | Uint8Array, opts?: { httpMetadata?: { contentType?: string } }) {
    this.objects.set(key, { data: new Uint8Array(data as ArrayBuffer), contentType: opts?.httpMetadata?.contentType });
  }
  async get(key: string) {
    const o = this.objects.get(key);
    if (!o) return null;
    return {
      body: new Blob([o.data as unknown as ArrayBuffer]).stream(),
      httpMetadata: { contentType: o.contentType },
      httpEtag: `"etag-${key.length}"`,
    };
  }
  async delete(key: string) {
    this.objects.delete(key);
  }
  /** Number of stored objects whose key starts with the prefix. */
  count(prefix: string) {
    return [...this.objects.keys()].filter((k) => k.startsWith(prefix)).length;
  }
}

/** A 1x1 PNG, standing in for a drawn signature. */
export const SIGNATURE_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

/** A signed consent form, as the app sends it with every new visit. */
export function consentPayload(overrides: Record<string, unknown> = {}) {
  return {
    language: "en",
    doctor_name: "Admin",
    procedures: "Scaling",
    signer_name: "Visit Patient",
    patient_signature: SIGNATURE_PNG,
    dentist_name: "Admin",
    dentist_signature: SIGNATURE_PNG,
    ...overrides,
  };
}

export const bucket = new FakeBucket();

export const env: Bindings = {
  BUCKET: bucket as unknown as R2Bucket,
  DATABASE_URL: TEST_DATABASE_URL,
  JWT_SECRET_KEY: "test-secret-key-for-tests-only-with-minimum-length",
  PIN_PEPPER: "test-pepper-for-tests-only-with-minimum-length",
  INVENTORY_ADDON_ENABLED: "true",
};

const app = createApp();
const { db: testDb } = createDb(TEST_DATABASE_URL);
export { testDb };

export const API = "/api/v1";

/** Response whose json() is loosely typed, so tests can read fields directly. */
export type TestResponse = Omit<Response, "json"> & { json(): Promise<any> };

/** Calls the app like the Workers runtime would, and waits for waitUntil() work. */
export async function call(
  method: string,
  path: string,
  opts: { token?: string; json?: unknown; form?: FormData; env?: Partial<Bindings> } = {},
): Promise<TestResponse> {
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (p: Promise<unknown>) => void pending.push(p),
    passThroughOnException: () => {},
  } as unknown as ExecutionContext;

  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body: BodyInit | undefined;
  if (opts.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.json);
  } else if (opts.form) {
    body = opts.form;
  }

  const res = await app.request(`${API}${path}`, { method, headers, body }, { ...env, ...opts.env }, ctx);
  await Promise.all(pending);
  return res as TestResponse;
}

export const get = (path: string, token?: string) => call("GET", path, { token });
export const post = (path: string, json: unknown, token?: string) => call("POST", path, { token, json });
export const patch = (path: string, json: unknown, token?: string) => call("PATCH", path, { token, json });
export const del = (path: string, token?: string) => call("DELETE", path, { token });

export async function createUser(name: string, role: "admin" | "staff", pin: string, isActive = true) {
  const [row] = await testDb
    .insert(users)
    .values({ name, role, pinHash: await hashPin(pin, env), isActive })
    .returning();
  const token = await createToken("access", { sub: row.id, role, name }, env);
  return { ...row, token };
}

export const createAdmin = () => createUser("Admin", "admin", "1234");
export const createStaffUser = () => createUser("Staff", "staff", "5678");

export async function resetDb() {
  await testDb.execute(sql`
    truncate table whatsapp_messages, activity_logs, prescriptions, visit_consents, visit_photos, visit_medications,
      visit_treatments, visits, appointments, patients, inventory_items, medication_masters,
      treatment_masters, users restart identity cascade`);
  await testDb.execute(sql`alter sequence patient_uid_seq restart with 1`);
  bucket.objects.clear();
}

/** Registers a beforeEach that gives every test an empty database. */
export function useCleanDb() {
  beforeEach(resetDb);
}
