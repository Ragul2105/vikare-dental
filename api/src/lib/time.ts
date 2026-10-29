// India has no DST, so Asia/Kolkata is always UTC+05:30. Doing the arithmetic
// by hand avoids shipping timezone data.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** ISO-8601 in IST, e.g. 2026-05-11T09:30:00+05:30 (fractional seconds only if non-zero). */
export function toIndiaIso(value: Date): string {
  const s = new Date(value.getTime() + IST_OFFSET_MS);
  const ms = s.getUTCMilliseconds();
  const frac = ms ? `.${pad(ms, 3)}000`.replace(/0+$/, "") : "";
  return (
    `${s.getUTCFullYear()}-${pad(s.getUTCMonth() + 1)}-${pad(s.getUTCDate())}` +
    `T${pad(s.getUTCHours())}:${pad(s.getUTCMinutes())}:${pad(s.getUTCSeconds())}${frac}+05:30`
  );
}

/** Accepts ISO strings with an offset, `Z`, or none (none means India time). */
export function parseIndiaDateTime(input: string): Date {
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(input);
  return new Date(hasZone ? input : `${input}+05:30`);
}

/** Calendar date (YYYY-MM-DD) of an instant, as seen in India. */
export function indiaDateString(value: Date = new Date()): string {
  return new Date(value.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** [start, end) of the India calendar day containing `dateStr`. */
export function indiaDayBounds(dateStr: string): [Date, Date] {
  const start = new Date(`${dateStr}T00:00:00+05:30`);
  return [start, new Date(start.getTime() + DAY_MS)];
}

export function indiaRangeBounds(dateStr: string, days: number): [Date, Date] {
  const [start] = indiaDayBounds(dateStr);
  return [start, new Date(start.getTime() + days * DAY_MS)];
}

export function formatIndiaTime12h(value: Date): string {
  const s = new Date(value.getTime() + IST_OFFSET_MS);
  const h = s.getUTCHours();
  return `${pad(h % 12 === 0 ? 12 : h % 12)}:${pad(s.getUTCMinutes())} ${h >= 12 ? "PM" : "AM"}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 24 Apr 2026 */
export function formatIndiaDate(value: Date): string {
  const s = new Date(value.getTime() + IST_OFFSET_MS);
  return `${pad(s.getUTCDate())} ${MONTHS[s.getUTCMonth()]} ${s.getUTCFullYear()}`;
}

/** Formats a YYYY-MM-DD string as 24 Apr 2026. */
export function formatDateString(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return `${pad(d)} ${MONTHS[m - 1]} ${y}`;
}
