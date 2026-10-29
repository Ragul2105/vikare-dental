import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { medicationMasters, treatmentMasters } from "../db/schema";
import { conflict, notFound } from "../lib/errors";
import { compact, first } from "./types";

type TreatmentInput = { name: string; description?: string | null; is_active?: boolean };
type MedicationInput = TreatmentInput & { default_dosage?: string | null };

export const listTreatments = (db: Db) =>
  db.select().from(treatmentMasters).where(eq(treatmentMasters.isActive, true)).orderBy(asc(treatmentMasters.name));

export async function createTreatment(db: Db, data: TreatmentInput, createdBy: string) {
  if (first(await db.select({ id: treatmentMasters.id }).from(treatmentMasters).where(eq(treatmentMasters.name, data.name)))) {
    throw conflict("Treatment already exists");
  }
  const [row] = await db
    .insert(treatmentMasters)
    .values({ name: data.name, description: data.description, isActive: data.is_active ?? true, createdBy })
    .returning();
  return row;
}

export async function updateTreatment(db: Db, id: string, data: Partial<TreatmentInput>) {
  const current = first(await db.select().from(treatmentMasters).where(eq(treatmentMasters.id, id)));
  if (!current) throw notFound("Treatment not found");
  if (data.name !== undefined && data.name !== current.name) {
    if (first(await db.select({ id: treatmentMasters.id }).from(treatmentMasters).where(eq(treatmentMasters.name, data.name)))) {
      throw conflict("Treatment already exists");
    }
  }
  const values = compact({ name: data.name, description: data.description, isActive: data.is_active });
  if (Object.keys(values).length === 0) return current;
  const [row] = await db.update(treatmentMasters).set(values).where(eq(treatmentMasters.id, id)).returning();
  return row;
}

export const listMedications = (db: Db) =>
  db.select().from(medicationMasters).where(eq(medicationMasters.isActive, true)).orderBy(asc(medicationMasters.name));

export async function createMedication(db: Db, data: MedicationInput, createdBy: string) {
  if (first(await db.select({ id: medicationMasters.id }).from(medicationMasters).where(eq(medicationMasters.name, data.name)))) {
    throw conflict("Medication already exists");
  }
  const [row] = await db
    .insert(medicationMasters)
    .values({
      name: data.name,
      description: data.description,
      defaultDosage: data.default_dosage,
      isActive: data.is_active ?? true,
      createdBy,
    })
    .returning();
  return row;
}

export async function updateMedication(db: Db, id: string, data: Partial<MedicationInput>) {
  const current = first(await db.select().from(medicationMasters).where(eq(medicationMasters.id, id)));
  if (!current) throw notFound("Medication not found");
  if (data.name !== undefined && data.name !== current.name) {
    if (first(await db.select({ id: medicationMasters.id }).from(medicationMasters).where(eq(medicationMasters.name, data.name)))) {
      throw conflict("Medication already exists");
    }
  }
  const values = compact({
    name: data.name,
    description: data.description,
    defaultDosage: data.default_dosage,
    isActive: data.is_active,
  });
  if (Object.keys(values).length === 0) return current;
  const [row] = await db.update(medicationMasters).set(values).where(eq(medicationMasters.id, id)).returning();
  return row;
}
