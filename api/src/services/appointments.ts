import { and, asc, eq, gte, gt, lt, notInArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "../db/client";
import { appointments, patients, users } from "../db/schema";
import type { Bindings } from "../env";
import { conflict, notFound, unprocessable } from "../lib/errors";
import { indiaRangeBounds, parseIndiaDateTime } from "../lib/time";
import { logEvent } from "../middleware/core";
import { sendAppointmentConfirmation } from "./whatsapp";
import { compact, first } from "./types";

const VALID_STATUSES = ["scheduled", "in_progress", "completed", "cancelled", "no_show"];
const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  scheduled: ["scheduled", "in_progress", "completed", "cancelled", "no_show"],
  in_progress: ["in_progress", "completed", "cancelled", "no_show"],
  completed: ["scheduled", "completed", "cancelled", "no_show"],
  cancelled: ["cancelled"],
  no_show: ["no_show"],
};
const MAX_DURATION_MIN = 480;

export type AppointmentWithPatient = {
  appointment: typeof appointments.$inferSelect;
  patientName: string | null;
  practitionerName: string | null;
};

const practitioner = alias(users, "practitioner");
const withNames = (db: Db) =>
  db
    .select({ appointment: appointments, patientName: patients.name, practitionerName: practitioner.name })
    .from(appointments)
    .leftJoin(patients, eq(patients.id, appointments.patientId))
    .leftJoin(practitioner, eq(practitioner.id, appointments.assignedPractitionerId));

/** Scheduled appointments whose end time has passed become completed. */
export async function autoCompleteDue(db: Db) {
  await db
    .update(appointments)
    .set({ status: "completed" })
    .where(
      and(
        eq(appointments.status, "scheduled"),
        sql`${appointments.scheduledAt} + ${appointments.durationMinutes} * interval '1 minute' <= now()`,
      ),
    );
}

async function fetchOne(db: Db, id: string, autoComplete = true): Promise<AppointmentWithPatient> {
  if (autoComplete) await autoCompleteDue(db);
  const row = first(await withNames(db).where(eq(appointments.id, id)));
  if (!row) throw notFound("Appointment not found");
  return row;
}

export const getAppointment = fetchOne;

async function ensurePractitioner(db: Db, id: string | null | undefined) {
  if (!id) return;
  const user = first(await db.select({ isActive: users.isActive }).from(users).where(eq(users.id, id)));
  if (!user || !user.isActive) throw notFound("Practitioner not found");
}

export async function listAppointments(db: Db, targetDate: string, range: "day" | "week") {
  const [start, end] = indiaRangeBounds(targetDate, range === "day" ? 1 : 7);
  await autoCompleteDue(db);
  const items = await withNames(db)
    .where(and(gte(appointments.scheduledAt, start), lt(appointments.scheduledAt, end)))
    .orderBy(asc(appointments.scheduledAt));
  return { items, range, date: targetDate };
}

/** Any active appointment overlapping [start, start+duration) is a conflict. */
async function checkConflict(db: Db, start: Date, durationMinutes: number, excludeId?: string) {
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  // Only appointments starting inside this window can overlap, since durations are capped.
  const earliest = new Date(start.getTime() - MAX_DURATION_MIN * 60_000);
  const candidates = await db
    .select()
    .from(appointments)
    .where(
      and(
        gt(appointments.scheduledAt, earliest),
        lt(appointments.scheduledAt, end),
        notInArray(appointments.status, ["cancelled", "no_show"]),
      ),
    );
  for (const existing of candidates) {
    if (excludeId && existing.id === excludeId) continue;
    const existingEnd = existing.scheduledAt.getTime() + existing.durationMinutes * 60_000;
    if (existing.scheduledAt.getTime() < end.getTime() && existingEnd > start.getTime()) {
      throw conflict({
        error_code: "APPOINTMENT_CONFLICT",
        message: "This time slot overlaps with an existing appointment",
        conflicting_appointment_id: existing.id,
      });
    }
  }
}

function validateTransition(current: string, next: string) {
  if (!VALID_STATUSES.includes(next)) throw unprocessable("Invalid appointment status");
  if (!(ALLOWED_TRANSITIONS[current] ?? [current]).includes(next)) {
    throw unprocessable(`Invalid status transition: ${current} -> ${next}`);
  }
}

export async function createAppointment(
  db: Db,
  env: Bindings,
  data: {
    patient_id: string;
    scheduled_at: string;
    duration_minutes: number;
    reason?: string | null;
    notes?: string | null;
    assigned_practitioner_id?: string | null;
  },
  createdBy: string,
) {
  const patient = first(await db.select().from(patients).where(eq(patients.id, data.patient_id)));
  if (!patient || patient.isDeleted) throw notFound("Patient not found");
  await ensurePractitioner(db, data.assigned_practitioner_id);

  const scheduledAt = parseIndiaDateTime(data.scheduled_at);
  await checkConflict(db, scheduledAt, data.duration_minutes);

  const [row] = await db
    .insert(appointments)
    .values({
      patientId: patient.id,
      scheduledAt,
      durationMinutes: data.duration_minutes,
      status: "scheduled",
      reason: data.reason,
      notes: data.notes,
      assignedPractitionerId: data.assigned_practitioner_id,
      createdBy,
    })
    .returning();
  // A failed confirmation must never fail the booking.
  try {
    await sendAppointmentConfirmation(db, env, patient, row);
  } catch (err) {
    logEvent("warn", "appointment_confirmation_send_failed", { appointment_id: row.id, error: String(err) });
  }
  return fetchOne(db, row.id, false);
}

export async function updateAppointment(
  db: Db,
  id: string,
  data: {
    scheduled_at?: string;
    duration_minutes?: number;
    status?: string;
    reason?: string | null;
    notes?: string | null;
    assigned_practitioner_id?: string | null;
  },
) {
  const { appointment } = await fetchOne(db, id);
  const newStart = data.scheduled_at ? parseIndiaDateTime(data.scheduled_at) : appointment.scheduledAt;
  const newDuration = data.duration_minutes ?? appointment.durationMinutes;

  if (newStart.getTime() !== appointment.scheduledAt.getTime() || newDuration !== appointment.durationMinutes) {
    await checkConflict(db, newStart, newDuration, appointment.id);
  }

  // Moving a finished appointment to a new time reopens it.
  let status = data.status;
  if (data.scheduled_at && status === undefined && ["completed", "cancelled", "no_show"].includes(appointment.status)) {
    status = "scheduled";
  }
  if (status !== undefined) validateTransition(appointment.status, status);
  if (data.assigned_practitioner_id !== undefined) await ensurePractitioner(db, data.assigned_practitioner_id);

  const values = compact({
    scheduledAt: data.scheduled_at ? newStart : undefined,
    durationMinutes: data.duration_minutes,
    status,
    reason: data.reason,
    notes: data.notes,
    assignedPractitionerId: data.assigned_practitioner_id,
  });
  if (Object.keys(values).length > 0) {
    await db.update(appointments).set(values).where(eq(appointments.id, id));
  }
  return fetchOne(db, id);
}

export async function cancelAppointment(db: Db, id: string, reason?: string) {
  const { appointment } = await fetchOne(db, id);
  validateTransition(appointment.status, "cancelled");
  const notes = reason
    ? appointment.notes
      ? `${appointment.notes}\nCancelled: ${reason}`.trim()
      : `Cancelled: ${reason}`
    : appointment.notes;
  await db.update(appointments).set({ status: "cancelled", notes }).where(eq(appointments.id, id));
}


