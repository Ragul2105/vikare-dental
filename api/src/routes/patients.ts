import { Hono } from "hono";
import type { AppEnv } from "../env";
import * as serialize from "../lib/serialize";
import { validate } from "../lib/validate";
import { requireAdmin, requireAuth } from "../middleware/auth";
import { id, patientCreate, patientListQuery, patientUpdate, reasonQuery } from "../schemas";
import * as patients from "../services/patients";
import { toVisitResponses } from "../services/visits";
import { z } from "zod";

const idParam = z.object({ patient_id: id });

export const patientRoutes = new Hono<AppEnv>()
  .use(requireAuth)
  .get("/", validate("query", patientListQuery), async (c) => {
    const { search, page, page_size } = c.req.valid("query");
    const result = await patients.listPatients(c.get("db"), search, page, page_size);
    return c.json({ ...result, items: result.items.map(serialize.patient) });
  })
  .post("/", validate("json", patientCreate), async (c) => {
    const row = await patients.createPatient(c.get("db"), c.req.valid("json"), c.get("user").id);
    return c.json(serialize.patient(row), 201);
  })
  .get("/:patient_id/visits", validate("param", idParam), async (c) => {
    const db = c.get("db");
    const rows = await patients.listPatientVisitRows(db, c.req.valid("param").patient_id);
    return c.json(await toVisitResponses(db, c.env, rows));
  })
  .get("/:patient_id", validate("param", idParam), async (c) =>
    c.json(serialize.patient(await patients.getPatientDetail(c.get("db"), c.req.valid("param").patient_id))),
  )
  .patch("/:patient_id", validate("param", idParam), validate("json", patientUpdate), async (c) =>
    c.json(
      serialize.patient(await patients.updatePatient(c.get("db"), c.req.valid("param").patient_id, c.req.valid("json"))),
    ),
  )
  .delete("/:patient_id", requireAdmin, validate("param", idParam), validate("query", reasonQuery), async (c) => {
    await patients.softDeletePatient(c.get("db"), c.req.valid("param").patient_id, c.req.valid("query").reason);
    return c.json({ message: "Patient deleted successfully" });
  });
