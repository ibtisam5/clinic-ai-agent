import { createHash } from "node:crypto";
import { query } from "./db";

/** Counts one hit in the current time window and says whether it is still within the limit. */
export async function withinLimit(key: string, limit: number, windowSeconds: number, now = Date.now()): Promise<boolean> {
  const start = new Date(Math.floor(now / 1000 / windowSeconds) * windowSeconds * 1000);
  const [{ count }] = await query<{ count: number }>(
    `insert into rate_limits (key, window_start) values ($1, $2)
     on conflict (key, window_start) do update set count = rate_limits.count + 1
     returning count`,
    [key, start],
  );
  if (count === 1) await query("delete from rate_limits where window_start < $1", [new Date(now - 2 * 86_400_000)]);
  return count <= limit;
}

/**
 * A short-lived identifier for the visitor. Vercel sets x-forwarded-for itself, so visitors
 * cannot fake it there. Behind another proxy, check that it overwrites the header too.
 */
export function visitorKey(headers: Headers): string {
  const ip = headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  return createHash("sha256").update(ip).digest("hex").slice(0, 32);
}
