import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { users } from "../db/schema";
import type { Bindings } from "../env";
import { intVar } from "../lib/config";
import { ApiError, unauthorized } from "../lib/errors";
import { createToken, decodeToken, hashPin, verifyPin } from "../lib/security";
import { first } from "./types";

const invalid = () => unauthorized("Invalid credentials");

async function issueTokens(env: Bindings, user: { id: string; role: string; name: string }) {
  const payload = { sub: user.id, role: user.role, name: user.name };
  return {
    access_token: await createToken("access", payload, env),
    refresh_token: await createToken("refresh", payload, env),
    token_type: "bearer",
  };
}

export async function listActiveUsers(db: Db) {
  return db
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(eq(users.isActive, true))
    .orderBy(asc(users.name));
}

export async function login(db: Db, env: Bindings, userId: string, pin: string) {
  const user = first(await db.select().from(users).where(eq(users.id, userId)).limit(1));
  if (!user || !user.isActive) throw invalid();

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    const minutes = Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60_000);
    throw new ApiError(429, {
      error_code: "ACCOUNT_LOCKED",
      message: `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
    });
  }

  if (!(await verifyPin(pin, user.pinHash, env))) {
    const maxAttempts = intVar(env.LOGIN_MAX_ATTEMPTS, 5);
    const attempts = user.failedPinAttempts + 1;
    const lock = attempts >= maxAttempts;
    await db
      .update(users)
      .set({
        failedPinAttempts: lock ? 0 : attempts,
        lockedUntil: lock ? new Date(now.getTime() + intVar(env.LOGIN_LOCK_MINUTES, 15) * 60_000) : null,
      })
      .where(eq(users.id, user.id));
    throw invalid();
  }

  await db
    .update(users)
    .set({ failedPinAttempts: 0, lockedUntil: null, lastLoginAt: now })
    .where(eq(users.id, user.id));
  return issueTokens(env, user);
}

export async function refresh(db: Db, env: Bindings, refreshToken: string) {
  let payload;
  try {
    payload = await decodeToken(refreshToken, env);
  } catch {
    throw unauthorized("Invalid refresh token");
  }
  if (payload.type !== "refresh") throw unauthorized("Invalid token type");

  const user = first(await db.select().from(users).where(eq(users.id, payload.sub)).limit(1));
  if (!user || !user.isActive) throw unauthorized("User not found or inactive");
  return issueTokens(env, user);
}

export { hashPin };
