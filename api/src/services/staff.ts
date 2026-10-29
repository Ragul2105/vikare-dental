import { asc, count, desc, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { activityLogs, users } from "../db/schema";
import type { Bindings } from "../env";
import { conflict, notFound } from "../lib/errors";
import { hashPin } from "../lib/security";
import { compact, first, offset } from "./types";

async function getStaff(db: Db, id: string) {
  const user = first(await db.select().from(users).where(eq(users.id, id)).limit(1));
  if (!user) throw notFound("Staff member not found");
  return user;
}

async function ensureUniqueName(db: Db, name: string) {
  if (first(await db.select({ id: users.id }).from(users).where(eq(users.name, name)).limit(1))) {
    throw conflict("Staff member name already exists");
  }
}

export const listStaff = (db: Db) => db.select().from(users).orderBy(asc(users.name));

type StaffProfile = { email?: string | null; mobile?: string | null; job_title?: string | null; schedule?: string | null };

const profileColumns = (d: StaffProfile) => ({
  email: d.email,
  mobile: d.mobile,
  jobTitle: d.job_title,
  schedule: d.schedule,
});

export async function createStaff(db: Db, env: Bindings, data: StaffProfile & { name: string; role: string; pin: string }) {
  await ensureUniqueName(db, data.name);
  const [row] = await db
    .insert(users)
    .values({
      name: data.name,
      role: data.role,
      ...profileColumns(data),
      pinHash: await hashPin(data.pin, env),
      isActive: true,
    })
    .returning();
  return row;
}

export async function updateStaff(
  db: Db,
  id: string,
  data: StaffProfile & { name?: string; role?: string; is_active?: boolean },
) {
  const user = await getStaff(db, id);
  if (data.name !== undefined && data.name !== user.name) await ensureUniqueName(db, data.name);
  const values = compact({ name: data.name, role: data.role, isActive: data.is_active, ...profileColumns(data) });
  if (Object.keys(values).length === 0) return user;
  const [row] = await db.update(users).set(values).where(eq(users.id, id)).returning();
  return row;
}

export async function deactivateStaff(db: Db, id: string) {
  await getStaff(db, id);
  await db.update(users).set({ isActive: false }).where(eq(users.id, id));
}

export async function resetPin(db: Db, env: Bindings, id: string, newPin: string) {
  await getStaff(db, id);
  await db
    .update(users)
    .set({ pinHash: await hashPin(newPin, env), failedPinAttempts: 0, lockedUntil: null })
    .where(eq(users.id, id));
}

export async function listActivityLogs(db: Db, page: number, pageSize: number) {
  const [{ total }] = await db.select({ total: count() }).from(activityLogs);
  const items = await db
    .select()
    .from(activityLogs)
    .orderBy(desc(activityLogs.createdAt))
    .offset(offset(page, pageSize))
    .limit(pageSize);
  return { items, total, page, page_size: pageSize };
}
