import { and, asc, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { patients, users, visits } from "../db/schema";
import { notFound } from "../lib/errors";
import { compact, first, likeEscape, offset } from "./types";

type PatientInput = {
  name?: string;
  mobile?: string;
  age?: number | null;
  gender?: string | null;
  address?: string | null;
  medical_history?: string | null;
  current_medications?: string | null;
  allergies?: string | null;
  blood_type?: string | null;
  clinical_flags?: string[] | null;
  was_hospitalized?: boolean | null;
  hospitalization_date?: string | null;
  hospitalization_reason?: string | null;
  past_dental_history?: string | null;
  whatsapp_enabled?: boolean;
};

const columns = (d: PatientInput) => ({
  name: d.name,
  mobile: d.mobile,
  age: d.age,
  gender: d.gender,
  address: d.address,
  medicalHistory: d.medical_history,
  currentMedications: d.current_medications,
  allergies: d.allergies,
  bloodType: d.blood_type,
  // NOT NULL columns: an explicit null from the client means "leave unchanged".
  clinicalFlags: d.clinical_flags ?? undefined,
  wasHospitalized: d.was_hospitalized ?? undefined,
  hospitalizationDate: d.hospitalization_date,
  hospitalizationReason: d.hospitalization_reason,
  pastDentalHistory: d.past_dental_history,
  whatsappEnabled: d.whatsapp_enabled,
});

type PatientRow = typeof patients.$inferSelect;

/** Adds the date of the latest visit and the name of the user who recorded it. */
export async function attachLatestVisit(db: Db, rows: PatientRow[]) {
  if (rows.length === 0) return [];
  const visitRows = await db
    .select({ patientId: visits.patientId, visitDate: visits.visitDate, doctorName: users.name })
    .from(visits)
    .innerJoin(users, eq(users.id, visits.createdBy))
    .where(inArray(visits.patientId, rows.map((r) => r.id)))
    .orderBy(asc(visits.patientId), desc(visits.visitDate), desc(visits.createdAt));
  const latest = new Map<string, { visitDate: string; doctorName: string }>();
  for (const v of visitRows) if (!latest.has(v.patientId)) latest.set(v.patientId, v);
  return rows.map((r) => ({
    ...r,
    lastVisitDate: latest.get(r.id)?.visitDate ?? null,
    doctorName: latest.get(r.id)?.doctorName ?? null,
  }));
}

export async function getPatient(db: Db, id: string) {
  const row = first(await db.select().from(patients).where(and(eq(patients.id, id), eq(patients.isDeleted, false))));
  if (!row) throw notFound("Patient not found");
  return row;
}

export async function getPatientDetail(db: Db, id: string) {
  const [row] = await attachLatestVisit(db, [await getPatient(db, id)]);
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
  return { items: await attachLatestVisit(db, items), total, page, page_size: pageSize };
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
