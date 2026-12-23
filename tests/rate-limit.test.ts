import { expect, it } from "vitest";
import { query } from "../src/lib/db";
import { withinLimit } from "../src/lib/rate-limit";

it("blocks after the limit, per visitor, until the window ends", async () => {
  const now = Date.UTC(2026, 0, 1);
  const hit = (key: string, at = now) => withinLimit(key, 2, 600, at);
  expect([await hit("a"), await hit("a"), await hit("a")]).toEqual([true, true, false]);
  expect(await hit("b")).toBe(true);
  expect(await hit("a", now + 600_000)).toBe(true);
});

it("deletes old counters", async () => {
  await withinLimit("old", 1, 600, Date.UTC(2026, 0, 1));
  await withinLimit("new", 1, 600, Date.UTC(2026, 0, 5));
  expect(await query("select key from rate_limits")).toEqual([{ key: "new" }]);
});
