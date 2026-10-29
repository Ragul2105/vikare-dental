import type { Db } from "../db/client";

/** Either the request's db handle or a transaction on it; both expose the same query API. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Conn = Db | Tx;

export const first = <T>(rows: T[]): T | undefined => rows[0];

export const offset = (page: number, pageSize: number) => (page - 1) * pageSize;

/** Escapes LIKE wildcards in user-supplied search text. */
export const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/** Drops undefined values so a PATCH only touches the fields the client sent. */
export function compact<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}
