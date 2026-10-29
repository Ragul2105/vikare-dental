import { Hono } from "hono";
import type { AppEnv } from "../env";
import { validate } from "../lib/validate";
import * as serialize from "../lib/serialize";
import { requireAuth } from "../middleware/auth";
import { loginRequest, refreshRequest } from "../schemas";
import * as auth from "../services/auth";

export const authRoutes = new Hono<AppEnv>()
  .get("/users", async (c) => {
    const items = await auth.listActiveUsers(c.get("db"));
    return c.json({ items: items.map(serialize.userSummary) });
  })
  .post("/login", validate("json", loginRequest), async (c) => {
    const { user_id, pin } = c.req.valid("json");
    return c.json(await auth.login(c.get("db"), c.env, user_id, pin));
  })
  .post("/refresh", validate("json", refreshRequest), async (c) => {
    const { refresh_token } = c.req.valid("json");
    return c.json(await auth.refresh(c.get("db"), c.env, refresh_token));
  })
  .post("/logout", requireAuth, (c) => c.body(null, 204));
