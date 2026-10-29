import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import { badRequest } from "../lib/errors";
import { validate } from "../lib/validate";
import { requireAuth } from "../middleware/auth";
import { id, visitCreate, visitUpdate } from "../schemas";
import * as prescriptions from "../services/prescriptions";
import * as visits from "../services/visits";

const visitParam = z.object({ visit_id: id });
const photoParam = z.object({ visit_id: id, photo_id: id });

export const visitRoutes = new Hono<AppEnv>()
  .use(requireAuth)
  .post("/", validate("json", visitCreate), async (c) =>
    c.json(await visits.createVisit(c.get("db"), c.env, c.req.valid("json"), c.get("user").id), 201),
  )
  .get("/:visit_id", validate("param", visitParam), async (c) =>
    c.json(await visits.getVisit(c.get("db"), c.env, c.req.valid("param").visit_id)),
  )
  .patch("/:visit_id", validate("param", visitParam), validate("json", visitUpdate), async (c) =>
    c.json(await visits.updateVisit(c.get("db"), c.env, c.req.valid("param").visit_id, c.req.valid("json"))),
  )
  .post("/:visit_id/photos", validate("param", visitParam), async (c) => {
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      throw badRequest("Expected multipart/form-data");
    }
    const files = form.getAll("files").filter((f): f is File => typeof f !== "string");
    const captions = form.getAll("captions").map(String);
    const created = await visits.uploadPhotos(
      c.get("db"),
      c.env,
      c.req.valid("param").visit_id,
      files,
      captions,
      c.get("user").id,
    );
    return c.json(created, 201);
  })
  .delete("/:visit_id/photos/:photo_id", validate("param", photoParam), async (c) => {
    const { visit_id, photo_id } = c.req.valid("param");
    await visits.deletePhoto(c.get("db"), c.env, visit_id, photo_id);
    return c.body(null, 204);
  })
  .post("/:visit_id/prescription", validate("param", visitParam), async (c) =>
    c.json(await prescriptions.generatePrescription(c.get("db"), c.env, c.req.valid("param").visit_id), 201),
  )
  .get("/:visit_id/prescription", validate("param", visitParam), async (c) =>
    c.json(await prescriptions.getPrescription(c.get("db"), c.env, c.req.valid("param").visit_id)),
  );
