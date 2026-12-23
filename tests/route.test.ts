import { beforeEach, expect, it } from "vitest";
import { POST } from "../src/app/api/chat/route";
import { query } from "../src/lib/db";

beforeEach(async () => {
  await query("truncate bookings, handoffs, questions, rate_limits");
});

const post = (body: unknown, ip = "203.0.113.1") =>
  POST(new Request("http://test/api/chat", { method: "POST", headers: { "x-forwarded-for": ip }, body: JSON.stringify(body) }));
const hello = { messages: [{ role: "user", text: "أريد حجز موعد" }] };

it("returns the agent's reply", async () => {
  const response = await post(hello);
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.text).toBeTruthy();
  expect(body.slots.length).toBeGreaterThan(0);
});

it("rejects malformed requests", async () => {
  expect((await post({ messages: [] })).status).toBe(400);
  expect((await post({ messages: [{ role: "assistant", text: "x" }] })).status).toBe(400);
});

it("limits one visitor without blocking others", async () => {
  for (let i = 0; i < 30; i++) await post(hello);
  expect((await post(hello)).status).toBe(429);
  expect((await post(hello, "203.0.113.2")).status).toBe(200);
});
