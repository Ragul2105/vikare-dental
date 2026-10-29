import { sql } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { notFound } from "../lib/errors";
import { verifyAsset } from "../lib/security";
import { requireAuth } from "../middleware/auth";
import { API_PREFIX } from "../lib/config";
import { getSummary } from "../services/dashboard";

export const healthRoutes = new Hono<AppEnv>().get("/health", async (c) => {
  try {
    await c.get("db").execute(sql`select 1`);
    return c.json({ status: "ok", database: "connected" });
  } catch {
    return c.json({ status: "error", database: "unreachable" }, 503);
  }
});

export const dashboardRoutes = new Hono<AppEnv>()
  .use(requireAuth)
  .get("/summary", async (c) => c.json(await getSummary(c.get("db"))));

/** Serves private R2 objects to holders of a signed, expiring URL. */
export const assetRoutes = new Hono<AppEnv>().get("/*", async (c) => {
  const key = decodeURIComponent(c.req.path.slice(`${API_PREFIX}/assets/`.length));
  const exp = c.req.query("exp") ?? "";
  const sig = c.req.query("sig") ?? "";
  if (!key || !(await verifyAsset(key, exp, sig, c.env))) throw notFound("Asset not found");

  const object = await c.env.BUCKET.get(key);
  if (!object) throw notFound("Asset not found");

  const remaining = Math.max(0, Number(exp) - Math.floor(Date.now() / 1000));
  return new Response(object.body, {
    headers: {
      "Content-Type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "Content-Disposition": "inline",
      "Cache-Control": `private, max-age=${Math.min(remaining, 3600)}`,
      ETag: object.httpEtag,
      "X-Content-Type-Options": "nosniff",
    },
  });
});
