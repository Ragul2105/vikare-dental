import type { MiddlewareHandler } from "hono";
import { activityLogs } from "../db/schema";
import type { AppEnv } from "../env";
import { API_PREFIX } from "../lib/config";
import { background, logEvent } from "./core";

const LOGGED = new Set(["patients", "appointments", "visits", "staff", "treatments", "medications", "inventory"]);
const MUTATING = new Set(["POST", "PATCH", "DELETE"]);

/** Audit trail for mutating requests, written after the response is sent. */
export const activityLogger: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  if (!MUTATING.has(c.req.method)) return;

  const rest = c.req.path.slice(API_PREFIX.length).split("/").filter(Boolean);
  const [entityType, entityId] = rest;
  if (!entityType || !LOGGED.has(entityType)) return;

  const db = c.get("db");
  const userId = c.get("user")?.id ?? null;
  const status = c.res.status;
  const method = c.req.method;
  const path = c.req.path;
  background(
    c,
    db
      .insert(activityLogs)
      .values({ userId, action: method, entityType, entityId: entityId ?? null, details: { path, status } })
      .catch((err) => logEvent("error", "activity_log_failed", { error: String(err), path })),
  );
};
