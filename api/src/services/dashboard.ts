import { and, asc, count, desc, eq, gte, lt, ne } from "drizzle-orm";
import type { Db } from "../db/client";
import { appointments, patients, treatmentMasters, users, visitTreatments } from "../db/schema";
import { indiaDateString, indiaDayBounds, toIndiaIso } from "../lib/time";
import { autoCompleteDue } from "./appointments";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** First day (YYYY-MM-DD) of each of the last six months, oldest first, ending with `today`'s month. */
function lastSixMonths(today: string): string[] {
  const [year, month] = today.split("-").map(Number);
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1 - (5 - i), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
  });
}

export async function getSummary(db: Db) {
  const today = indiaDateString();
  await autoCompleteDue(db);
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

  const [monthStart] = indiaDayBounds(`${today.slice(0, 7)}-01`);
  const [{ total: newPatients }] = await db
    .select({ total: count() })
    .from(patients)
    .where(and(eq(patients.isDeleted, false), gte(patients.createdAt, monthStart)));

  const treatmentCount = count(visitTreatments.id);
  const topTreatments = await db
    .select({ name: treatmentMasters.name, count: treatmentCount })
    .from(treatmentMasters)
    .innerJoin(visitTreatments, eq(visitTreatments.treatmentId, treatmentMasters.id))
    .groupBy(treatmentMasters.id, treatmentMasters.name)
    .orderBy(desc(treatmentCount), asc(treatmentMasters.name))
    .limit(5);

  const months = lastSixMonths(today);
  const [trendStart] = indiaDayBounds(months[0]);
  const trendRows = await db
    .select({ scheduledAt: appointments.scheduledAt })
    .from(appointments)
    .where(and(gte(appointments.scheduledAt, trendStart), ne(appointments.status, "cancelled")));
  const perMonth = new Map<string, number>();
  for (const { scheduledAt } of trendRows) {
    const key = `${indiaDateString(scheduledAt).slice(0, 7)}-01`;
    perMonth.set(key, (perMonth.get(key) ?? 0) + 1);
  }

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
    completed_today: rows.filter(({ appointment }) => appointment.status === "completed").length,
    new_patients_this_month: newPatients,
    top_treatments: topTreatments,
    appointment_trend: months.map((m) => ({ month: MONTHS[Number(m.slice(5, 7)) - 1], count: perMonth.get(m) ?? 0 })),
  };
}
