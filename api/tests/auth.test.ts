import { describe, expect, it } from "vitest";
import { call, createAdmin, createUser, get, post, testDb, useCleanDb } from "./helpers";
import { users } from "../src/db/schema";
import { eq } from "drizzle-orm";

useCleanDb();

describe("auth", () => {
  it("lists only active users and never exposes pin hashes", async () => {
    await createUser("Admin", "admin", "1234");
    await createUser("Inactive", "staff", "5678", false);
    const res = await get("/auth/users");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toEqual({ id: expect.any(String), name: "Admin", role: "admin" });
  });

  it("logs in with the right PIN and returns bearer tokens", async () => {
    const admin = await createAdmin();
    const res = await post("/auth/login", { user_id: admin.id, pin: "1234" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.token_type).toBe("bearer");
    expect(body.access_token).toBeTruthy();
    expect(body.refresh_token).toBeTruthy();
    const [row] = await testDb.select().from(users).where(eq(users.id, admin.id));
    expect(row.lastLoginAt).not.toBeNull();
  });

  it("rejects a wrong PIN, then locks the account after repeated failures", async () => {
    const admin = await createAdmin();
    for (let i = 0; i < 5; i++) {
      const res = await post("/auth/login", { user_id: admin.id, pin: "9999" });
      expect(res.status).toBe(401);
    }
    // Even the right PIN is refused while locked.
    const locked = await post("/auth/login", { user_id: admin.id, pin: "1234" });
    expect(locked.status).toBe(429);
    expect((await locked.json()).error_code).toBe("ACCOUNT_LOCKED");
  });

  it("rejects malformed login bodies with the validation error shape", async () => {
    const admin = await createAdmin();
    const res = await post("/auth/login", { user_id: admin.id, pin: "12" });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error_code).toBe("VALIDATION_ERROR");
    expect(Array.isArray(body.details)).toBe(true);
  });

  it("refreshes tokens, and refuses an access token as a refresh token", async () => {
    const admin = await createAdmin();
    const login = await (await post("/auth/login", { user_id: admin.id, pin: "1234" })).json();

    const ok = await post("/auth/refresh", { refresh_token: login.refresh_token });
    expect(ok.status).toBe(200);
    expect((await ok.json()).access_token).toBeTruthy();

    const bad = await post("/auth/refresh", { refresh_token: login.access_token });
    expect(bad.status).toBe(401);
  });

  it("requires a valid bearer token on protected routes", async () => {
    expect((await get("/patients")).status).toBe(401);
    expect((await get("/patients", "not-a-token")).status).toBe(401);
    const admin = await createAdmin();
    expect((await get("/patients", admin.token)).status).toBe(200);
  });

  it("revokes access when a user is deactivated", async () => {
    const admin = await createAdmin();
    await testDb.update(users).set({ isActive: false }).where(eq(users.id, admin.id));
    expect((await get("/patients", admin.token)).status).toBe(401);
  });

  it("logout returns 204", async () => {
    const admin = await createAdmin();
    expect((await call("POST", "/auth/logout", { token: admin.token })).status).toBe(204);
  });

  it("health does not need auth", async () => {
    const res = await get("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", database: "connected" });
  });
});
