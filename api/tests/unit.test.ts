import { describe, expect, it } from "vitest";
import {
  formatDateString,
  indiaDateString,
  indiaDayBounds,
  parseIndiaDateTime,
  toIndiaIso,
} from "../src/lib/time";
import { createToken, decodeToken, hashPin, signAsset, verifyAsset, verifyPin } from "../src/lib/security";
import { env } from "./helpers";

describe("time helpers", () => {
  it("formats instants in IST", () => {
    expect(toIndiaIso(new Date("2026-05-11T04:00:00Z"))).toBe("2026-05-11T09:30:00+05:30");
    expect(toIndiaIso(new Date("2026-05-10T18:45:00Z"))).toBe("2026-05-11T00:15:00+05:30");
    expect(toIndiaIso(new Date("2026-05-11T04:00:00.250Z"))).toBe("2026-05-11T09:30:00.25+05:30");
  });

  it("parses with and without an offset", () => {
    expect(parseIndiaDateTime("2026-05-11T09:30:00").toISOString()).toBe("2026-05-11T04:00:00.000Z");
    expect(parseIndiaDateTime("2026-05-11T09:30:00+05:30").toISOString()).toBe("2026-05-11T04:00:00.000Z");
    expect(parseIndiaDateTime("2026-05-11T04:00:00Z").toISOString()).toBe("2026-05-11T04:00:00.000Z");
  });

  it("finds the India calendar date and day bounds", () => {
    expect(indiaDateString(new Date("2026-05-10T19:00:00Z"))).toBe("2026-05-11");
    const [start, end] = indiaDayBounds("2026-05-11");
    expect(start.toISOString()).toBe("2026-05-10T18:30:00.000Z");
    expect(end.toISOString()).toBe("2026-05-11T18:30:00.000Z");
    expect(formatDateString("2026-04-24")).toBe("24 Apr 2026");
  });
});

describe("security", () => {
  it("hashes PINs with a random salt and verifies them", async () => {
    const a = await hashPin("1234", env);
    const b = await hashPin("1234", env);
    expect(a).not.toBe(b);
    expect(a.startsWith("pbkdf2-sha256$100000$")).toBe(true);
    expect(await verifyPin("1234", a, env)).toBe(true);
    expect(await verifyPin("1235", a, env)).toBe(false);
  });

  it("a different pepper cannot verify the hash (database-only leaks are useless)", async () => {
    const hash = await hashPin("1234", env);
    expect(await verifyPin("1234", hash, { PIN_PEPPER: "another-pepper-another-pepper-xx" })).toBe(false);
  });

  it("rejects malformed stored hashes instead of throwing", async () => {
    expect(await verifyPin("1234", "$2b$12$bcrypt-style-hash-from-the-python-backend", env)).toBe(false);
    expect(await verifyPin("1234", "", env)).toBe(false);
  });

  it("signs tokens that carry the right claims", async () => {
    const token = await createToken("access", { sub: "u1", role: "admin", name: "A" }, env);
    const payload = await decodeToken(token, env);
    expect(payload).toMatchObject({ sub: "u1", role: "admin", type: "access" });
    await expect(decodeToken(token, { ...env, JWT_SECRET_KEY: "x".repeat(40) })).rejects.toThrow();
  });

  it("signed asset URLs bind the key and expiry", async () => {
    const { exp, sig } = await signAsset("a/b.jpg", env);
    expect(await verifyAsset("a/b.jpg", String(exp), sig, env)).toBe(true);
    expect(await verifyAsset("a/c.jpg", String(exp), sig, env)).toBe(false);
    expect(await verifyAsset("a/b.jpg", String(exp + 1), sig, env)).toBe(false);
    expect(await verifyAsset("a/b.jpg", "1", sig, env)).toBe(false);
  });

  it("asset URLs are stable within a time bucket so image caches keep working", async () => {
    const a = await signAsset("k.jpg", env);
    const b = await signAsset("k.jpg", env);
    expect(a).toEqual(b);
  });
});
