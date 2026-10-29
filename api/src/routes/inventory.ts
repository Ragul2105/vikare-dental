import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import * as serialize from "../lib/serialize";
import { validate } from "../lib/validate";
import { requireAdmin, requireAuth } from "../middleware/auth";
import { id, inventoryCreate, inventoryUpdate } from "../schemas";
import * as inventory from "../services/inventory";

export const inventoryRoutes = new Hono<AppEnv>()
  .use(requireAuth, requireAdmin)
  .get("/", async (c) => c.json({ items: (await inventory.listItems(c.get("db"))).map(serialize.inventoryItem) }))
  .post("/", validate("json", inventoryCreate), async (c) =>
    c.json(serialize.inventoryItem(await inventory.createItem(c.get("db"), c.req.valid("json"), c.get("user").id)), 201),
  )
  .get("/alerts", async (c) =>
    c.json({ items: (await inventory.listLowStock(c.get("db"))).map(serialize.inventoryItem) }),
  )
  .patch("/:item_id", validate("param", z.object({ item_id: id })), validate("json", inventoryUpdate), async (c) =>
    c.json(
      serialize.inventoryItem(await inventory.updateItem(c.get("db"), c.req.valid("param").item_id, c.req.valid("json"))),
    ),
  );
