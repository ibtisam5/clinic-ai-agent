import { createHash, timingSafeEqual } from "node:crypto";

const digest = (text: string) => createHash("sha256").update(text).digest();

/** HTTP Basic auth for the dashboard. Without a password it opens in development only. */
export function isAdmin(authorization: string | null): boolean {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return process.env.NODE_ENV === "development";
  if (!authorization?.startsWith("Basic ")) return false;
  const given = Buffer.from(authorization.slice(6), "base64").toString("utf8");
  return timingSafeEqual(digest(given), digest(`admin:${password}`));
}
