import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import * as serialize from "../lib/serialize";
import { validate } from "../lib/validate";
import { requireAdmin, requireAuth } from "../middleware/auth";
import { id, medicationCreate, medicationUpdate, treatmentCreate, treatmentUpdate } from "../schemas";
import * as masters from "../services/masters";

// Mounted at the API root: /treatments and /medications.
// Guards are path-scoped: see the note in staff.ts.
export const masterRoutes = new Hono<AppEnv>()
  .use("/treatments", requireAuth)
  .use("/treatments/*", requireAuth)
  .use("/medications", requireAuth)
  .use("/medications/*", requireAuth)
  .get("/treatments", async (c) =>
    c.json({ items: (await masters.listTreatments(c.get("db"))).map(serialize.treatment) }),
  )
  .post("/treatments", requireAdmin, validate("json", treatmentCreate), async (c) =>
    c.json(serialize.treatment(await masters.createTreatment(c.get("db"), c.req.valid("json"), c.get("user").id)), 201),
  )
  .patch(
    "/treatments/:treatment_id",
    requireAdmin,
    validate("param", z.object({ treatment_id: id })),
    validate("json", treatmentUpdate),
    async (c) =>
      c.json(
        serialize.treatment(
          await masters.updateTreatment(c.get("db"), c.req.valid("param").treatment_id, c.req.valid("json")),
        ),
      ),
  )
  .get("/medications", async (c) =>
    c.json({ items: (await masters.listMedications(c.get("db"))).map(serialize.medication) }),
  )
  .post("/medications", requireAdmin, validate("json", medicationCreate), async (c) =>
    c.json(serialize.medication(await masters.createMedication(c.get("db"), c.req.valid("json"), c.get("user").id)), 201),
  )
  .patch(
    "/medications/:medication_id",
    requireAdmin,
    validate("param", z.object({ medication_id: id })),
    validate("json", medicationUpdate),
    async (c) =>
      c.json(
        serialize.medication(
          await masters.updateMedication(c.get("db"), c.req.valid("param").medication_id, c.req.valid("json")),
        ),
      ),
  );
