import { and, asc, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import type { Db } from "../db/client";
import {
  appointments,
  medicationMasters,
  patients,
  treatmentMasters,
  visitConsents,
  visitMedications,
  visitPhotos,
  visitTreatments,
  visits,
  type DentalFinding,
} from "../db/schema";
import type { Bindings } from "../env";
import { badRequest, conflict, notFound, unprocessable } from "../lib/errors";
import { deleteObject, putObject, signedUrl } from "../lib/storage";
import type { visitConsentCreate } from "../schemas";
import { compact, first, type Conn } from "./types";

type VisitRow = typeof visits.$inferSelect;
type MedicationItem = {
  medication_id: string;
  dosage: string;
  quantity: number;
};
type ConsentInput = z.infer<typeof visitConsentCreate>;

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MAX_SIGNATURE_BYTES = 1024 * 1024;

/** Attaches photos, treatments and medications to visit rows and shapes the API response. */
export async function toVisitResponses(
  db: Conn,
  env: Bindings,
  rows: VisitRow[],
) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [photos, treatments, medications, consents] = await Promise.all([
    db
      .select()
      .from(visitPhotos)
      .where(inArray(visitPhotos.visitId, ids))
      .orderBy(asc(visitPhotos.uploadedAt)),
    db
      .select({ row: visitTreatments, name: treatmentMasters.name })
      .from(visitTreatments)
      .innerJoin(
        treatmentMasters,
        eq(treatmentMasters.id, visitTreatments.treatmentId),
      )
      .where(inArray(visitTreatments.visitId, ids)),
    db
      .select({ row: visitMedications, name: medicationMasters.name })
      .from(visitMedications)
      .innerJoin(
        medicationMasters,
        eq(medicationMasters.id, visitMedications.medicationId),
      )
      .where(inArray(visitMedications.visitId, ids)),
    db.select().from(visitConsents).where(inArray(visitConsents.visitId, ids)),
  ]);

  const consentViews = new Map(
    await Promise.all(
      consents.map(
        async (c) =>
          [
            c.visitId,
            {
              id: c.id,
              language: c.language,
              doctor_name: c.doctorName,
              procedures: c.procedures,
              signer_name: c.signerName,
              signer_relationship: c.signerRelationship,
              patient_signature_url: await signedUrl(
                env,
                c.patientSignatureKey,
              ),
              dentist_name: c.dentistName,
              dentist_signature_url: await signedUrl(
                env,
                c.dentistSignatureKey,
              ),
              dentist_notes: c.dentistNotes,
              signed_at: c.signedAt,
            },
          ] as const,
      ),
    ),
  );

  const photoViews = await Promise.all(
    photos.map(async (p) => ({
      visitId: p.visitId,
      view: {
        id: p.id,
        photo_url: await signedUrl(env, p.s3Key),
        caption: p.caption,
        uploaded_by: p.uploadedBy,
        uploaded_at: p.uploadedAt,
      },
    })),
  );

  return rows.map((v) => ({
    id: v.id,
    patient_id: v.patientId,
    appointment_id: v.appointmentId,
    visit_date: v.visitDate,
    notes: v.notes,
    diagnosis: v.diagnosis,
    follow_up_required: v.followUpRequired,
    follow_up_date: v.followUpDate,
    follow_up_notes: v.followUpNotes,
    dental_findings: v.dentalFindings,
    consent: consentViews.get(v.id) ?? null,
    photos: photoViews.filter((p) => p.visitId === v.id).map((p) => p.view),
    treatments: treatments
      .filter((t) => t.row.visitId === v.id)
      .map((t) => ({
        id: t.row.id,
        treatment_id: t.row.treatmentId,
        treatment_name: t.name,
        notes: t.row.notes,
      })),
    medications: medications
      .filter((m) => m.row.visitId === v.id)
      .map((m) => ({
        id: m.row.id,
        medication_id: m.row.medicationId,
        medication_name: m.name,
        dosage: m.row.dosage,
        quantity: m.row.quantity,
      })),
    created_by: v.createdBy,
    created_at: v.createdAt,
    updated_at: v.updatedAt,
  }));
}

export async function getVisitRow(db: Conn, id: string) {
  const row = first(await db.select().from(visits).where(eq(visits.id, id)));
  if (!row) throw notFound("Visit not found");
  return row;
}

export async function getVisit(db: Db, env: Bindings, id: string) {
  const [view] = await toVisitResponses(db, env, [await getVisitRow(db, id)]);
  return view;
}

async function replaceTreatments(
  tx: Conn,
  visitId: string,
  treatmentIds: string[],
) {
  await tx.delete(visitTreatments).where(eq(visitTreatments.visitId, visitId));
  if (treatmentIds.length === 0) return;
  const masters = await tx
    .select({ id: treatmentMasters.id })
    .from(treatmentMasters)
    .where(
      and(
        inArray(treatmentMasters.id, treatmentIds),
        eq(treatmentMasters.isActive, true),
      ),
    );
  const known = new Set(masters.map((m) => m.id));
  const missing = treatmentIds.filter((id) => !known.has(id));
  if (missing.length)
    throw notFound(`Unknown treatment ids: ${missing.join(", ")}`);
  await tx
    .insert(visitTreatments)
    .values(treatmentIds.map((treatmentId) => ({ visitId, treatmentId })));
}

async function replaceMedications(
  tx: Conn,
  visitId: string,
  items: MedicationItem[],
) {
  await tx
    .delete(visitMedications)
    .where(eq(visitMedications.visitId, visitId));
  if (items.length === 0) return;
  const ids = items.map((i) => i.medication_id);
  const masters = await tx
    .select({ id: medicationMasters.id })
    .from(medicationMasters)
    .where(
      and(
        inArray(medicationMasters.id, ids),
        eq(medicationMasters.isActive, true),
      ),
    );
  const known = new Set(masters.map((m) => m.id));
  const missing = ids.filter((id) => !known.has(id));
  if (missing.length)
    throw notFound(`Unknown medication ids: ${missing.join(", ")}`);
  await tx
    .insert(visitMedications)
    .values(
      items.map((i) => ({
        visitId,
        medicationId: i.medication_id,
        dosage: i.dosage,
        quantity: i.quantity,
      })),
    );
}

export async function createVisit(
  db: Db,
  env: Bindings,
  data: {
    patient_id: string;
    appointment_id?: string | null;
    visit_date: string;
    notes?: string | null;
    diagnosis?: string | null;
    treatment_ids: string[];
    medication_items: MedicationItem[];
    follow_up_required?: boolean;
    follow_up_date?: string | null;
    follow_up_notes?: string | null;
    dental_findings: DentalFinding[];
    consent: ConsentInput;
  },
  createdBy: string,
) {
  // Check both signatures before touching the database or storage.
  const patientPng = decodeSignature(
    data.consent.patient_signature,
    "patient_signature",
  );
  const dentistPng = decodeSignature(
    data.consent.dentist_signature,
    "dentist_signature",
  );
  const storedKeys: string[] = [];

  try {
    const visitId = await db.transaction(async (tx) => {
      const patient = first(
        await tx
          .select()
          .from(patients)
          .where(eq(patients.id, data.patient_id)),
      );
      if (!patient || patient.isDeleted) throw notFound("Patient not found");

      let appointment;
      if (data.appointment_id) {
        appointment = first(
          await tx
            .select()
            .from(appointments)
            .where(eq(appointments.id, data.appointment_id)),
        );
        if (!appointment) throw notFound("Appointment not found");
        if (appointment.patientId !== patient.id)
          throw conflict("Appointment does not belong to patient");
      }

      const [visit] = await tx
        .insert(visits)
        .values({
          patientId: patient.id,
          appointmentId: data.appointment_id ?? null,
          visitDate: data.visit_date,
          notes: data.notes,
          diagnosis: data.diagnosis,
          followUpRequired: data.follow_up_required ?? false,
          followUpDate: data.follow_up_date,
          followUpNotes: data.follow_up_notes,
          dentalFindings: data.dental_findings,
          createdBy,
        })
        .returning({ id: visits.id });

      await replaceTreatments(tx, visit.id, data.treatment_ids);
      await replaceMedications(tx, visit.id, data.medication_items);
      if (appointment && appointment.status === "scheduled") {
        await tx
          .update(appointments)
          .set({ status: "completed" })
          .where(eq(appointments.id, appointment.id));
      }

      const [year, month] = data.visit_date.split("-");
      const folder = `visit-consents/${year}/${month}/${patient.id}/${visit.id}`;
      const patientKey = `${folder}/patient-signature.png`;
      const dentistKey = `${folder}/dentist-signature.png`;
      await putObject(env, patientKey, patientPng, "image/png");
      storedKeys.push(patientKey);
      await putObject(env, dentistKey, dentistPng, "image/png");
      storedKeys.push(dentistKey);

      const consent = data.consent;
      await tx.insert(visitConsents).values({
        visitId: visit.id,
        language: consent.language,
        doctorName: consent.doctor_name,
        procedures: consent.procedures,
        signerName: consent.signer_name,
        signerRelationship: consent.signer_relationship,
        patientSignatureKey: patientKey,
        dentistName: consent.dentist_name,
        dentistSignatureKey: dentistKey,
        dentistNotes: consent.dentist_notes,
        createdBy,
      });
      return visit.id;
    });
    return getVisit(db, env, visitId);
  } catch (err) {
    // The visit was rolled back: don't leave its signature files behind.
    await Promise.allSettled(storedKeys.map((key) => deleteObject(env, key)));
    throw err;
  }
}

/** Decodes a base64 PNG signature, refusing anything that is not a reasonably sized PNG. */
function decodeSignature(encoded: string, field: string): Uint8Array {
  const base64 = encoded.startsWith("data:")
    ? encoded.slice(encoded.indexOf(",") + 1)
    : encoded;
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
  } catch {
    throw unprocessable(`${field} is not valid base64`);
  }
  if (bytes.length === 0 || bytes.length > MAX_SIGNATURE_BYTES) {
    throw unprocessable(`${field} is empty or too large`);
  }
  if (!PNG_MAGIC.every((b, i) => bytes[i] === b)) {
    throw unprocessable(`${field} must be a PNG image`);
  }
  return bytes;
}

export async function updateVisit(
  db: Db,
  env: Bindings,
  id: string,
  data: {
    notes?: string | null;
    diagnosis?: string | null;
    treatment_ids?: string[];
    medication_items?: MedicationItem[];
    follow_up_required?: boolean | null;
    follow_up_date?: string | null;
    follow_up_notes?: string | null;
    dental_findings?: DentalFinding[];
  },
) {
  await db.transaction(async (tx) => {
    await getVisitRow(tx, id);
    const values = compact({
      notes: data.notes,
      diagnosis: data.diagnosis,
      // NOT NULL column: an explicit null from the client means "leave unchanged".
      followUpRequired: data.follow_up_required ?? undefined,
      followUpDate: data.follow_up_date,
      followUpNotes: data.follow_up_notes,
      dentalFindings: data.dental_findings,
    });
    if (Object.keys(values).length > 0) {
      await tx.update(visits).set(values).where(eq(visits.id, id));
    } else {
      await tx
        .update(visits)
        .set({ updatedAt: new Date() })
        .where(eq(visits.id, id));
    }
    if (data.treatment_ids !== undefined)
      await replaceTreatments(tx, id, data.treatment_ids);
    if (data.medication_items !== undefined)
      await replaceMedications(tx, id, data.medication_items);
  });
  return getVisit(db, env, id);
}

// --- Photos ------------------------------------------------------------------

const ALLOWED_PHOTO_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MAX_PHOTOS_PER_UPLOAD = 10;

/**
 * Stores uploaded photos in R2. The Flutter app already resizes and compresses
 * before upload (flutter_image_compress), so the Worker stores bytes as received
 * and avoids CPU-heavy image work.
 */
export async function uploadPhotos(
  db: Db,
  env: Bindings,
  visitId: string,
  files: File[],
  captions: string[],
  uploadedBy: string,
) {
  const visit = await getVisitRow(db, visitId);
  if (files.length === 0) throw badRequest("No files uploaded");
  if (files.length > MAX_PHOTOS_PER_UPLOAD)
    throw badRequest(`Maximum ${MAX_PHOTOS_PER_UPLOAD} photos per upload`);

  for (const file of files) {
    if (!ALLOWED_PHOTO_TYPES[file.type]) {
      throw badRequest(
        `Unsupported file type: ${file.type}. Allowed: JPEG, PNG, WebP`,
      );
    }
    if (file.size > MAX_PHOTO_BYTES)
      throw badRequest("Photo is too large (max 10 MB)");
  }

  const [year, month] = visit.visitDate.split("-");
  const stored: (typeof visitPhotos.$inferInsert)[] = [];
  for (const [index, file] of files.entries()) {
    const photoId = crypto.randomUUID();
    const key = `visit-photos/${year}/${month}/${visit.patientId}/${visitId}/${photoId}.${ALLOWED_PHOTO_TYPES[file.type]}`;
    await putObject(env, key, await file.arrayBuffer(), file.type);
    stored.push({
      id: photoId,
      visitId,
      s3Key: key,
      photoUrl: key,
      caption: captions[index] || null,
      uploadedBy,
    });
  }

  try {
    const rows = await db.insert(visitPhotos).values(stored).returning();
    return Promise.all(
      rows.map(async (p) => ({
        id: p.id,
        photo_url: await signedUrl(env, p.s3Key),
        caption: p.caption,
        uploaded_by: p.uploadedBy,
        uploaded_at: p.uploadedAt,
      })),
    );
  } catch (err) {
    // Don't leave orphaned objects behind if the metadata insert fails.
    await Promise.allSettled(stored.map((p) => deleteObject(env, p.s3Key)));
    throw err;
  }
}

export async function deletePhoto(
  db: Db,
  env: Bindings,
  visitId: string,
  photoId: string,
) {
  const photo = first(
    await db.select().from(visitPhotos).where(eq(visitPhotos.id, photoId)),
  );
  if (!photo || photo.visitId !== visitId) throw notFound("Photo not found");
  await deleteObject(env, photo.s3Key);
  await db.delete(visitPhotos).where(eq(visitPhotos.id, photoId));
}
