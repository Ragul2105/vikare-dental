import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import * as serialize from "../lib/serialize";
import { indiaDateString } from "../lib/time";
import { validate } from "../lib/validate";
import { requireAuth } from "../middleware/auth";
import { appointmentCreate, appointmentListQuery, appointmentUpdate, id, optionalReasonQuery } from "../schemas";
import * as appointments from "../services/appointments";

const idParam = z.object({ appointment_id: id });
const view = ({ appointment, patientName, practitionerName }: appointments.AppointmentWithPatient) =>
  serialize.appointment(appointment, patientName, practitionerName);

export const appointmentRoutes = new Hono<AppEnv>()
  .use(requireAuth)
  .get("/", validate("query", appointmentListQuery), async (c) => {
    const { date, range } = c.req.valid("query");
    const result = await appointments.listAppointments(c.get("db"), date ?? indiaDateString(), range);
    return c.json({ ...result, items: result.items.map(view) });
  })
  .post("/", validate("json", appointmentCreate), async (c) =>
    c.json(view(await appointments.createAppointment(c.get("db"), c.env, c.req.valid("json"), c.get("user").id)), 201),
  )
  .get("/:appointment_id", validate("param", idParam), async (c) =>
    c.json(view(await appointments.getAppointment(c.get("db"), c.req.valid("param").appointment_id))),
  )
  .patch("/:appointment_id", validate("param", idParam), validate("json", appointmentUpdate), async (c) =>
    c.json(
      view(await appointments.updateAppointment(c.get("db"), c.req.valid("param").appointment_id, c.req.valid("json"))),
    ),
  )
  .delete("/:appointment_id", validate("param", idParam), validate("query", optionalReasonQuery), async (c) => {
    await appointments.cancelAppointment(c.get("db"), c.req.valid("param").appointment_id, c.req.valid("query").reason);
    return c.json({ message: "Appointment cancelled successfully" });
  });
