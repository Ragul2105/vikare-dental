import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import * as serialize from "../lib/serialize";
import { validate } from "../lib/validate";
import { requireAdmin, requireAuth } from "../middleware/auth";
import { id, paginationQuery, pinReset, staffCreate, staffUpdate } from "../schemas";
import * as staff from "../services/staff";

const idParam = z.object({ staff_id: id });

// Mounted at the API root: /staff and /activity-logs.
// The guards are path-scoped on purpose: this router is mounted at "/", and an
// unscoped .use() would also guard routes registered after it (e.g. /health).
export const staffRoutes = new Hono<AppEnv>()
  .use("/staff", requireAuth, requireAdmin)
  .use("/staff/*", requireAuth, requireAdmin)
  .use("/activity-logs", requireAuth, requireAdmin)
  .get("/staff", async (c) => c.json({ items: (await staff.listStaff(c.get("db"))).map(serialize.staff) }))
  .post("/staff", validate("json", staffCreate), async (c) =>
    c.json(serialize.staff(await staff.createStaff(c.get("db"), c.env, c.req.valid("json"))), 201),
  )
  .patch("/staff/:staff_id", validate("param", idParam), validate("json", staffUpdate), async (c) =>
    c.json(serialize.staff(await staff.updateStaff(c.get("db"), c.req.valid("param").staff_id, c.req.valid("json")))),
  )
  .delete("/staff/:staff_id", validate("param", idParam), async (c) => {
    await staff.deactivateStaff(c.get("db"), c.req.valid("param").staff_id);
    return c.json({ message: "Staff member deactivated successfully" });
  })
  .post("/staff/:staff_id/reset-pin", validate("param", idParam), validate("json", pinReset), async (c) => {
    await staff.resetPin(c.get("db"), c.env, c.req.valid("param").staff_id, c.req.valid("json").new_pin);
    return c.json({ message: "PIN reset successfully" });
  })
  .get("/activity-logs", validate("query", paginationQuery), async (c) => {
    const { page, page_size } = c.req.valid("query");
    const result = await staff.listActivityLogs(c.get("db"), page, page_size);
    return c.json({ ...result, items: result.items.map(serialize.activityLog) });
  });
