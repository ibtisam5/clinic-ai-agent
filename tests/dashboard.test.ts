import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { isAdmin } from "../src/lib/admin";
import { query } from "../src/lib/db";
import { runDemoAgent } from "../src/lib/demo-agent";
import * as store from "../src/lib/store";

beforeEach(async () => {
  await query("truncate bookings, handoffs, questions, rate_limits");
});
afterEach(() => vi.unstubAllEnvs());

it("frees the slot when a booking is cancelled", async () => {
  const slot = (await store.availableSlots())[0].id;
  const booking = (await store.createBooking({ slot, name: "سارة", phone: "0500000000", service: "كشف" }))!;
  expect(await store.upcomingBookings()).toHaveLength(1);
  await store.cancelBooking(booking.id);
  expect(await store.upcomingBookings()).toEqual([]);
  expect((await store.availableSlots())[0].id).toBe(slot);
});

it("closes only the chosen handoff", async () => {
  const first = await store.createHandoff({ name: "خالد", phone: "0500000001", reason: "سؤال" });
  const second = await store.createHandoff({ name: "منى", phone: "0500000002", reason: "سؤال" });
  await store.completeHandoff(first.id);
  expect((await store.openHandoffs()).map((h) => h.id)).toEqual([second.id]);
});

it("counts repeats of an unanswered question and ignores answered ones", async () => {
  for (const text of ["هل عندكم مواقف سيارات؟", "هل عندكم مواقف سيارات", "ما أوقات الدوام؟"]) {
    await runDemoAgent([{ role: "user", text }]);
  }
  const questions = await store.unansweredQuestions();
  expect(questions).toHaveLength(1);
  expect(questions[0].count).toBe(2);
  await store.dismissQuestion(questions[0].id);
  expect(await store.unansweredQuestions()).toEqual([]);
});

it("protects the dashboard", () => {
  const header = (login: string) => `Basic ${Buffer.from(login).toString("base64")}`;
  vi.stubEnv("ADMIN_PASSWORD", "");
  vi.stubEnv("NODE_ENV", "production");
  expect(isAdmin(null)).toBe(false);
  vi.stubEnv("NODE_ENV", "development");
  expect(isAdmin(null)).toBe(true);
  vi.stubEnv("ADMIN_PASSWORD", "test-only");
  expect(isAdmin(null)).toBe(false);
  expect(isAdmin(header("admin:wrong"))).toBe(false);
  expect(isAdmin(header("admin:test-only"))).toBe(true);
});
