import type { Bindings } from "../env";
import { badRequest } from "./errors";
import { API_PREFIX } from "./config";
import { signAsset } from "./security";

export function assertSafeKey(key: string) {
  if (!key || key.startsWith("/") || key.split("/").some((p) => p === ".." || p === "")) {
    throw badRequest("Invalid storage key");
  }
}

export async function putObject(env: Bindings, key: string, data: ArrayBuffer | Uint8Array, contentType: string) {
  assertSafeKey(key);
  await env.BUCKET.put(key, data, { httpMetadata: { contentType } });
}

export async function deleteObject(env: Bindings, key: string) {
  assertSafeKey(key);
  await env.BUCKET.delete(key);
}

/** Relative URL, resolved against the API origin by the Flutter app. */
export async function signedUrl(env: Bindings, key: string): Promise<string> {
  const { exp, sig } = await signAsset(key, env);
  const path = key.split("/").map(encodeURIComponent).join("/");
  return `${API_PREFIX}/assets/${path}?exp=${exp}&sig=${sig}`;
}
