import { and, asc, count, desc, eq, ilike, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { patients, visits } from "../db/schema";
import { notFound } from "../lib/errors";
import { compact, first, likeEscape, offset } from "./types";

type PatientInput = {
  name?: string;
  mobile?: string;
  age?: number | null;
  gender?: string | null;
  address?: string | null;
  medical_history?: string | null;
  allergies?: string | null;
  whatsapp_enabled?: boolean;
};

const columns = (d: PatientInput) => ({
  name: d.name,
  mobile: d.mobile,
  age: d.age,
  gender: d.gender,
  address: d.address,
  medicalHistory: d.medical_history,
  allergies: d.allergies,
  whatsappEnabled: d.whatsapp_enabled,
});

export async function getPatient(db: Db, id: string) {
  const row = first(await db.select().from(patients).where(and(eq(patients.id, id), eq(patients.isDeleted, false))));
  if (!row) throw notFound("Patient not found");
  return row;
}

export async function createPatient(db: Db, data: PatientInput & { name: string; mobile: string }, createdBy: string) {
  const [{ next }] = await db.execute<{ next: string }>(sql`select nextval('patient_uid_seq')::text as next`);
  const patientUid = `PAT-${String(next).padStart(6, "0")}`;
  const [row] = await db
    .insert(patients)
    .values({ ...columns(data), name: data.name, mobile: data.mobile, patientUid, createdBy })
    .returning();
  return row;
}

export async function listPatients(db: Db, search: string | undefined, page: number, pageSize: number) {
  let where = eq(patients.isDeleted, false);
  if (search) {
    const pattern = `%${likeEscape(search)}%`;
    where = and(
      where,
      or(ilike(patients.name, pattern), ilike(patients.patientUid, pattern), ilike(patients.mobile, pattern)),
    )!;
  }
  const [{ total }] = await db.select({ total: count() }).from(patients).where(where);
  const items = await db
    .select()
    .from(patients)
    .where(where)
    .orderBy(asc(patients.name))
    .offset(offset(page, pageSize))
    .limit(pageSize);
  return { items, total, page, page_size: pageSize };
}

export async function updatePatient(db: Db, id: string, data: PatientInput) {
  await getPatient(db, id);
  const values = compact(columns(data));
  if (Object.keys(values).length === 0) return getPatient(db, id);
  const [row] = await db.update(patients).set(values).where(eq(patients.id, id)).returning();
  return row;
}

export async function softDeletePatient(db: Db, id: string, reason: string) {
  const patient = await getPatient(db, id);
  if (patient.isDeleted) return;
  await db.update(patients).set({ isDeleted: true, deletedAt: new Date(), deletionReason: reason }).where(eq(patients.id, id));
}

export async function listPatientVisitRows(db: Db, patientId: string) {
  const patient = await getPatient(db, patientId);
  return db
    .select()
    .from(visits)
    .where(eq(visits.patientId, patient.id))
    .orderBy(desc(visits.visitDate), desc(visits.createdAt));
}
