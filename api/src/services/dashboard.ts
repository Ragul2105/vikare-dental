import { and, asc, count, eq, gte, lt, ne } from "drizzle-orm";
import type { Db } from "../db/client";
import { appointments, patients, users } from "../db/schema";
import { indiaDateString, indiaDayBounds, toIndiaIso } from "../lib/time";

export async function getSummary(db: Db) {
  const today = indiaDateString();
  const [start, end] = indiaDayBounds(today);

  const rows = await db
    .select({ appointment: appointments, patientName: patients.name })
    .from(appointments)
    .leftJoin(patients, eq(patients.id, appointments.patientId))
    .where(and(gte(appointments.scheduledAt, start), lt(appointments.scheduledAt, end), ne(appointments.status, "cancelled")))
    .orderBy(asc(appointments.scheduledAt));
  const [{ total: totalPatients }] = await db
    .select({ total: count() })
    .from(patients)
    .where(eq(patients.isDeleted, false));
  const [{ total: totalStaff }] = await db.select({ total: count() }).from(users).where(eq(users.isActive, true));

  return {
    today,
    appointments_today: rows.length,
    appointments: rows.map(({ appointment: a, patientName }) => ({
      id: a.id,
      patient_id: a.patientId,
      patient_name: patientName ?? "Unknown",
      scheduled_at: toIndiaIso(a.scheduledAt),
      duration_minutes: a.durationMinutes,
      status: a.status,
      reason: a.reason,
    })),
    total_patients: totalPatients,
    total_staff: totalStaff,
  };
}
