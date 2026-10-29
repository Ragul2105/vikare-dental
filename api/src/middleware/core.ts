import type { Context, MiddlewareHandler } from "hono";
import { createDb } from "../db/client";
import type { AppEnv } from "../env";

/** Run work after the response is sent (Workers waitUntil), tracked so tests can flush it. */
export function background(c: Context<AppEnv>, work: Promise<unknown>) {
  c.get("background").push(work.catch((err) => logEvent("error", "background_task_failed", { error: String(err) })));
}

export function logEvent(level: "info" | "warn" | "error", event: string, fields: Record<string, unknown> = {}) {
  console[level === "error" ? "error" : "log"](JSON.stringify({ level, event, ...fields }));
}

export const requestContext: MiddlewareHandler<AppEnv> = async (c, next) => {
  const requestId = crypto.randomUUID();
  const started = Date.now();
  c.set("requestId", requestId);
  c.set("background", []);
  await next();
  c.res.headers.set("X-Request-ID", requestId);
  logEvent("info", "request_completed", {
    request_id: requestId,
    method: c.req.method,
    path: c.req.path,
    status_code: c.res.status,
    duration_ms: Date.now() - started,
    user_id: c.get("user")?.id ?? null,
  });
};

/**
 * Opens a per-request database handle and closes it once the response and any
 * background work (e.g. the activity log write) have finished.
 */
export const withDb: MiddlewareHandler<AppEnv> = async (c, next) => {
  const { db, close } = createDb(c.env.DATABASE_URL);
  c.set("db", db);
  try {
    await next();
  } finally {
    const pending = Promise.allSettled(c.get("background")).then(() => close());
    try {
      c.executionCtx.waitUntil(pending);
    } catch {
      // No ExecutionContext (only when the app is called directly without one).
      void pending;
    }
  }
};
