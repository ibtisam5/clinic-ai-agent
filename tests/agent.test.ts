import { beforeEach, describe, expect, it } from "vitest";
import { query } from "../src/lib/db";
import { runDemoAgent } from "../src/lib/demo-agent";
import { searchKnowledge } from "../src/lib/knowledge";
import { availableSlots, createBooking } from "../src/lib/store";
import type { ChatMessage } from "../src/lib/types";

beforeEach(async () => {
  await query("truncate bookings, handoffs, questions, rate_limits");
});

const user = (text: string): ChatMessage => ({ role: "user", text });
const bot = (text: string): ChatMessage => ({ role: "assistant", text });
const saved = (table: string) => query(`select * from ${table}`);

describe("knowledge search", () => {
  it.each([
    ["كم سعر تنظيف الاسنان؟", "تنظيف الأسنان"],
    ["بكم تبييض الأسنان", "تبييض الأسنان"],
    ["ما أوقات الدوام؟", "أوقات الدوام"],
    ["هل تقبلون التأمين؟", "التأمين الطبي"],
    ["ما سياسة إلغاء الموعد؟", "إلغاء الموعد أو تأجيله"],
    ["هل تعالجون الأطفال؟", "علاج الأطفال"],
    ["كم سعر التقويم الشفاف؟", "تقويم الأسنان"],
  ])("%s", (question, heading) => {
    expect(searchKnowledge(question, 1)[0]?.heading).toBe(heading);
  });

  it("finds nothing for a topic the files do not cover", () => {
    expect(searchKnowledge("هل عندكم مواقف سيارات؟")).toEqual([]);
  });
});

describe("booking", () => {
  const now = new Date("2026-12-23T07:30:00Z"); // Wednesday 10:30 in Riyadh

  it("skips past hours and the weekend", async () => {
    const ids = (await availableSlots(now)).map((s) => s.id);
    expect(ids[0]).toBe("2026-12-23 11:00");
    expect(ids.some((id) => id.startsWith("2026-12-25") || id.startsWith("2026-12-26"))).toBe(false);
  });

  it("refuses a taken or invalid slot", async () => {
    const input = { slot: "2026-12-24 10:00", name: "سارة", phone: "0500000000", service: "كشف" };
    expect(await createBooking(input, now)).not.toBeNull();
    expect(await createBooking(input, now)).toBeNull();
    expect(await createBooking({ ...input, slot: "2026-12-25 10:00" }, now)).toBeNull();
    expect(await saved("bookings")).toHaveLength(1);
  });
});

describe("demo agent", () => {
  it("books through a full conversation, with Arabic digits", async () => {
    const offer = await runDemoAgent([user("أريد حجز موعد")]);
    const slot = offer.slots[0];
    const history = [user("أريد حجز موعد"), bot(offer.text), user(`أريد موعد ${slot.label} (${slot.id})`)];
    const ask = await runDemoAgent(history);
    const done = await runDemoAgent([...history, bot(ask.text), user("اسمي سارة أحمد ورقمي ٠٥٠٠٠٠٠٠٠٠")]);
    expect(done.confirmation?.kind).toBe("booking");
    expect((await saved("bookings"))[0]).toMatchObject({ slot: slot.id, phone: "0500000000" });
    expect((await saved("bookings"))[0].name).toBe("سارة أحمد");
  });

  it("hands an unknown question to staff", async () => {
    const question = user("هل عندكم مواقف سيارات؟");
    const offer = await runDemoAgent([question]);
    const done = await runDemoAgent([question, bot(offer.text), user("خالد 0500000001")]);
    expect(done.confirmation?.kind).toBe("handoff");
    expect((await saved("handoffs"))[0]).toMatchObject({ name: "خالد", reason: question.text });
  });

  it("answers a cancellation question from the policy instead of offering slots", async () => {
    const answer = await runDemoAgent([user("ما سياسة إلغاء الموعد؟")]);
    expect(answer.slots).toEqual([]);
    expect(answer.sources).toHaveLength(1);
  });
});

it("gives a slot to one visitor only when several ask at once", async () => {
  const slot = (await availableSlots())[0].id;
  const attempts = ["أ", "ب", "ج", "د"].map((name) => createBooking({ slot, name, phone: "0500000000", service: "كشف" }));
  expect((await Promise.all(attempts)).filter(Boolean)).toHaveLength(1);
});
