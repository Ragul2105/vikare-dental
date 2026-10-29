import { eq } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import { users } from "../db/schema";
import type { AppEnv } from "../env";
import { unauthorized, forbidden } from "../lib/errors";
import { decodeToken } from "../lib/security";

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const header = c.req.header("Authorization") ?? "";
  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) {
    throw unauthorized("Not authenticated");
  }

  let payload;
  try {
    payload = await decodeToken(token, c.env);
  } catch {
    throw unauthorized("Token is invalid or expired");
  }
  if (payload.type !== "access" || !payload.sub) {
    throw unauthorized("Invalid token");
  }

  const [user] = await c
    .get("db")
    .select({ id: users.id, name: users.name, role: users.role, isActive: users.isActive })
    .from(users)
    .where(eq(users.id, payload.sub))
    .limit(1);
  if (!user || !user.isActive) {
    throw unauthorized("User not found or inactive");
  }

  c.set("user", { id: user.id, name: user.name, role: user.role });
  await next();
};

export const requireRole =
  (...roles: string[]): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    if (!roles.includes(c.get("user").role)) {
      throw forbidden(`Access denied. Required role: ${roles.join(", ")}`);
    }
    await next();
  };

export const requireAdmin = requireRole("admin");
