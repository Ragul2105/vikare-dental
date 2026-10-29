import { and, asc, eq, gte, gt, lt, notInArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { appointments, patients } from "../db/schema";
import { conflict, notFound, unprocessable } from "../lib/errors";
import { indiaRangeBounds, parseIndiaDateTime } from "../lib/time";
import { compact, first } from "./types";

const VALID_STATUSES = ["scheduled", "in_progress", "completed", "cancelled", "no_show"];
const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  scheduled: ["scheduled", "in_progress", "completed", "cancelled", "no_show"],
  in_progress: ["in_progress", "completed", "cancelled", "no_show"],
  completed: ["completed"],
  cancelled: ["cancelled"],
  no_show: ["no_show"],
};
const MAX_DURATION_MIN = 480;

export type AppointmentWithPatient = { appointment: typeof appointments.$inferSelect; patientName: string | null };

async function fetchOne(db: Db, id: string): Promise<AppointmentWithPatient> {
  const row = first(
    await db
      .select({ appointment: appointments, patientName: patients.name })
      .from(appointments)
      .leftJoin(patients, eq(patients.id, appointments.patientId))
      .where(eq(appointments.id, id)),
  );
  if (!row) throw notFound("Appointment not found");
  return row;
}

export const getAppointment = fetchOne;

export async function listAppointments(db: Db, targetDate: string, range: "day" | "week") {
  const [start, end] = indiaRangeBounds(targetDate, range === "day" ? 1 : 7);
  const items = await db
    .select({ appointment: appointments, patientName: patients.name })
    .from(appointments)
    .leftJoin(patients, eq(patients.id, appointments.patientId))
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
  data: { patient_id: string; scheduled_at: string; duration_minutes: number; reason?: string | null; notes?: string | null },
  createdBy: string,
) {
  const patient = first(await db.select().from(patients).where(eq(patients.id, data.patient_id)));
  if (!patient || patient.isDeleted) throw notFound("Patient not found");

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
      createdBy,
    })
    .returning();
  return fetchOne(db, row.id);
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
  },
) {
  const { appointment } = await fetchOne(db, id);
  const newStart = data.scheduled_at ? parseIndiaDateTime(data.scheduled_at) : appointment.scheduledAt;
  const newDuration = data.duration_minutes ?? appointment.durationMinutes;

  if (newStart.getTime() !== appointment.scheduledAt.getTime() || newDuration !== appointment.durationMinutes) {
    await checkConflict(db, newStart, newDuration, appointment.id);
  }
  if (data.status !== undefined) validateTransition(appointment.status, data.status);

  const values = compact({
    scheduledAt: data.scheduled_at ? newStart : undefined,
    durationMinutes: data.duration_minutes,
    status: data.status,
    reason: data.reason,
    notes: data.notes,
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


