import { sign, verify } from "hono/jwt";
import type { Bindings } from "../env";
import { intVar } from "./config";

// PIN hashing: PBKDF2-SHA256 over HMAC(pepper, pin).
//
// * bcrypt is far too slow for the Workers Free 10 ms CPU limit (measured ~60 ms
//   per verify at cost 10). 100k PBKDF2 iterations is ~6 ms, which is also the
//   most Workers' WebCrypto allows.
// * A 4-digit PIN has only 10,000 values, so hash cost cannot protect it if the
//   database leaks. The pepper lives in a Worker secret, not the database, so a
//   database-only leak is useless, and login lockout limits online guessing.
const ITERATIONS = 100_000;
const enc = new TextEncoder();

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pepperedPin(pin: string, pepper: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(pin)));
}

async function derive(pin: string, pepper: string, salt: Uint8Array, iterations: number) {
  const secret = await pepperedPin(pin, pepper);
  const key = await crypto.subtle.importKey("raw", secret, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPin(pin: string, env: Pick<Bindings, "PIN_PEPPER">): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(pin, env.PIN_PEPPER, salt, ITERATIONS);
  return `pbkdf2-sha256$${ITERATIONS}$${toB64(salt)}$${toB64(hash)}`;
}

export async function verifyPin(
  pin: string,
  stored: string,
  env: Pick<Bindings, "PIN_PEPPER">,
): Promise<boolean> {
  const [scheme, iterations, salt, hash] = stored.split("$");
  if (scheme !== "pbkdf2-sha256" || !iterations || !salt || !hash) return false;
  const actual = await derive(pin, env.PIN_PEPPER, fromB64(salt), Number(iterations));
  const expected = fromB64(hash);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

// --- JWT ---------------------------------------------------------------------

export type TokenPayload = { sub: string; role: string; name: string };

export async function createToken(
  kind: "access" | "refresh",
  payload: TokenPayload,
  env: Bindings,
): Promise<string> {
  const lifetimeSeconds =
    kind === "access"
      ? intVar(env.ACCESS_TOKEN_EXPIRE_MINUTES, 60) * 60
      : intVar(env.REFRESH_TOKEN_EXPIRE_DAYS, 7) * 24 * 3600;
  const now = Math.floor(Date.now() / 1000);
  return sign({ ...payload, type: kind, iat: now, exp: now + lifetimeSeconds }, env.JWT_SECRET_KEY, "HS256");
}

export async function decodeToken(token: string, env: Bindings) {
  return (await verify(token, env.JWT_SECRET_KEY, "HS256")) as TokenPayload & { type: string };
}

// --- Signed asset URLs -------------------------------------------------------
// Photos and PDFs live in a private R2 bucket and are served through the Worker.
// A URL is `<path>?exp=<unix>&sig=<hmac>`; no R2 API keys are needed.

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const assetSecret = (env: Bindings) => env.ASSET_SIGNING_SECRET || env.JWT_SECRET_KEY;

export async function signAsset(key: string, env: Bindings): Promise<{ exp: number; sig: string }> {
  // Expiry snaps to the next-but-one bucket boundary, so a URL stays identical
  // for a whole bucket and the app's image cache keeps working.
  const bucket = intVar(env.ASSET_URL_TTL_SECONDS, 3600);
  const exp = (Math.floor(Date.now() / 1000 / bucket) + 2) * bucket;
  return { exp, sig: await hmacHex(assetSecret(env), `${key}\n${exp}`) };
}

export async function verifyAsset(key: string, exp: string, sig: string, env: Bindings): Promise<boolean> {
  const expN = Number(exp);
  if (!Number.isFinite(expN) || expN < Date.now() / 1000) return false;
  const expected = await hmacHex(assetSecret(env), `${key}\n${expN}`);
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}
