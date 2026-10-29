import type { Db } from "./db/client";

export type Bindings = {
  BUCKET: R2Bucket;
  DATABASE_URL: string;
  JWT_SECRET_KEY: string;
  PIN_PEPPER: string;
  ASSET_SIGNING_SECRET?: string;
  WATI_API_URL?: string;
  WATI_API_TOKEN?: string;
  ENVIRONMENT?: string;
  INVENTORY_ADDON_ENABLED?: string;
  CORS_ORIGINS?: string;
  ACCESS_TOKEN_EXPIRE_MINUTES?: string;
  REFRESH_TOKEN_EXPIRE_DAYS?: string;
  ASSET_URL_TTL_SECONDS?: string;
  LOGIN_MAX_ATTEMPTS?: string;
  LOGIN_LOCK_MINUTES?: string;
};

export type AuthUser = {
  id: string;
  name: string;
  role: string;
};

export type Variables = {
  db: Db;
  user: AuthUser;
  requestId: string;
  background: Promise<unknown>[];
};

export type AppEnv = { Bindings: Bindings; Variables: Variables };
