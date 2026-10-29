import { Hono } from "hono";
import { cors } from "hono/cors";
import type { AppEnv } from "./env";
import { API_PREFIX, boolVar, corsOrigins } from "./lib/config";
import { handleError } from "./lib/errors";
import { activityLogger } from "./middleware/activity";
import { requestContext, withDb } from "./middleware/core";
import { appointmentRoutes } from "./routes/appointments";
import { authRoutes } from "./routes/auth";
import { inventoryRoutes } from "./routes/inventory";
import { masterRoutes } from "./routes/masters";
import { assetRoutes, dashboardRoutes, healthRoutes } from "./routes/misc";
import { patientRoutes } from "./routes/patients";
import { staffRoutes } from "./routes/staff";
import { visitRoutes } from "./routes/visits";

export function createApp() {
  const app = new Hono<AppEnv>().basePath(API_PREFIX);

  app.use(requestContext);
  app.use((c, next) => {
    const origins = corsOrigins(c.env);
    return origins.length ? cors({ origin: origins, credentials: true })(c, next) : next();
  });
  app.use(withDb);
  app.use(activityLogger);

  app.route("/auth", authRoutes);
  app.route("/patients", patientRoutes);
  app.route("/appointments", appointmentRoutes);
  app.route("/visits", visitRoutes);
  app.route("/dashboard", dashboardRoutes);
  app.route("/assets", assetRoutes);
  app.route("/", staffRoutes);
  app.route("/", masterRoutes);
  app.route("/", healthRoutes);
  // The inventory add-on is feature-flagged, as in the Python backend.
  app.use("/inventory/*", async (c, next) => {
    if (!boolVar(c.env.INVENTORY_ADDON_ENABLED)) return c.json({ error_code: "HTTP_ERROR", message: "Not Found", details: null }, 404);
    return next();
  });
  app.route("/inventory", inventoryRoutes);

  app.onError(handleError);
  app.notFound((c) => c.json({ error_code: "HTTP_ERROR", message: "Not Found", details: null }, 404));
  return app;
}


