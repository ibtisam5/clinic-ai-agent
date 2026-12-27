import { beforeEach, describe, expect, it, vi, afterEach } from "vitest";
import { query } from "../src/lib/db";
import { runDemoAgent } from "../src/lib/demo-agent";
import { matchSlots } from "../src/lib/slot-request";
import { availableSlots, unansweredQuestions } from "../src/lib/store";
import type { ChatMessage } from "../src/lib/types";

const NOW = new Date("2026-12-27T09:47:00Z"); // Sunday 13:47 in Muscat

beforeEach(async () => {
  await query("truncate bookings, handoffs, questions, rate_limits");
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** Sends the messages one by one, keeping the history as the page does. */
async function chat(...texts: string[]) {
  const history: ChatMessage[] = [];
  let reply = await runDemoAgent([{ role: "user", text: texts[0] }]);
  for (const [i, text] of texts.entries()) {
    history.push({ role: "user", text });
    if (i) reply = await runDemoAgent(history);
    history.push({ role: "assistant", text: reply.text });
  }
  return reply;
}

describe("the conversation that went wrong", () => {
  it("answers whether an appointment is needed before offering slots", async () => {
    const reply = await chat("يحتاج موعد مسبق ؟");
    expect(reply.sources[0]).toContain("موعد مسبق");
    expect(reply.slots.length).toBeGreaterThan(0);
  });

  it("books a time written in words", async () => {
    const chosen = await chat("يحتاج موعد مسبق ؟", "جميل يناسبني بكره الساعه 9");
    expect(chosen.text).toContain("28 ديسمبر");
    expect(chosen.text).toContain("9:00 ص");
    const done = await chat("يحتاج موعد مسبق ؟", "جميل يناسبني بكره الساعه 9", "سارة رقم الهاتف:0500000000");
    expect(done.confirmation?.detail).toContain("28 ديسمبر");
    expect(await query("select slot, name from bookings")).toEqual([{ slot: "2026-12-28 09:00", name: "سارة" }]);
  });

  it("lets the visitor change the chosen time", async () => {
    await chat("احجز بكره الساعة 9", "لا خليها بكره الساعة 10", "سارة 0500000000");
    expect(await query("select slot from bookings")).toEqual([{ slot: "2026-12-28 10:00" }]);
  });

  it("offers only tomorrow when asked for tomorrow", async () => {
    const reply = await chat("لسه م خلعت انا احجز موعد الحين لبكره");
    expect(reply.slots.length).toBeGreaterThan(0);
    expect(reply.slots.every((s) => s.id.startsWith("2026-12-28"))).toBe(true);
  });

  it("explains how to prepare for a visit", async () => {
    expect((await chat("هل فيه شي اعمله قبل لا اوصل ؟")).sources[0]).toContain("قبل الزيارة");
  });
});

describe("times written in words", () => {
  it.each([
    ["بكره الساعة ٩", ["2026-12-28 09:00"]],
    ["بكرة 10 الصبح", ["2026-12-28 10:00"]],
    ["اليوم 5 العصر", ["2026-12-27 17:00"]],
    ["بعد بكره الساعه سبعه", ["2026-12-29 19:00"]],
    ["الثلاثاء الساعة 4", ["2026-12-29 16:00"]],
    ["يوم الخميس الساعة 11 ص", ["2026-12-31 11:00"]],
    ["بكره 9 مساء", []],
    ["الجمعة الساعة 10", []],
    ["بكره الساعة 9:30", []],
  ])("%s", async (text, expected) => {
    expect(matchSlots(text, await availableSlots(), NOW)?.slots.map((s) => s.id)).toEqual(expected);
  });

  it.each(["صباح الخير", "كم سعر التبييض؟", "ابي اكلم احد"])("sees no time in: %s", async (text) => {
    expect(matchSlots(text, await availableSlots(), NOW)).toBeNull();
  });

  it("does not turn a greeting into a morning filter", async () => {
    expect((await chat("صباح الخير ابي موعد")).slots[0].id).toBe("2026-12-27 16:00");
  });
});

describe("clinic time", () => {
  it("uses Muscat time to decide which slots are left and what tomorrow means", async () => {
    // 15:30 UTC is 19:30 in Muscat but 18:30 in Riyadh, where the 19:00 slot would still be open.
    expect((await availableSlots(new Date("2026-12-27T15:30:00Z")))[0].id).toBe("2026-12-28 09:00");
    // 20:30 UTC on Sunday is already Monday in Muscat.
    vi.setSystemTime(new Date("2026-12-27T20:30:00Z"));
    expect((await chat("ابي موعد بكره")).slots[0].id).toBe("2026-12-29 09:00");
  });
});

describe("prices", () => {
  it.each([
    ["كم سعر الكشف؟", "10 ريالات عمانية"],
    ["كم سعر تنظيف الأسنان؟", "20 ريالًا عمانيًا"],
    ["بكم التبييض", "80 ريالًا عمانيًا"],
    ["كم سعر الحشوة", "25 ريالًا عمانيًا"],
    ["كم سعر علاج العصب", "90 ريالًا عمانيًا"],
    ["كم التقويم الشفاف", "1100 ريال عماني"],
    ["ما سياسة إلغاء الموعد؟", "5 ريالات عمانية"],
  ])("%s", async (text, price) => {
    expect((await chat(text)).text).toContain(price);
  });
});

describe("closed days", () => {
  it.each(["أبغى موعد تنظيف يوم الجمعة الساعة 10", "احجز لي السبت", "ابي موعد الجمعه الصبح"])("%s", async (text) => {
    const reply = await chat(text);
    expect(reply.text).toContain("مغلقة يومي الجمعة والسبت");
    expect(reply.slots.length).toBeGreaterThan(0);
  });

  it("notices that tomorrow is a Friday", async () => {
    vi.setSystemTime(new Date("2026-12-31T09:00:00Z"));
    expect((await chat("ابي موعد بكره الساعة 9")).text).toContain("مغلقة");
  });

  it("does not call an open day closed", async () => {
    expect((await chat("ابي موعد الاثنين الساعة 2")).text).not.toContain("مغلقة");
  });
});

describe("answers only when sure", () => {
  it.each([
    ["متى تفتحون؟", "أوقات الدوام"],
    ["تشتغلون السبت؟", "أوقات الدوام"],
    ["ابغى الغي الموعد", "إلغاء الموعد أو تأجيله"],
    ["لو تأخرت عن الموعد وش يصير", "التأخر عن الموعد"],
    ["تقبلون فيزا؟", "طرق الدفع"],
    ["ضرسي يوجعني مره", "الحالات الطارئة"],
    ["كم التقويم الشفاف", "تقويم الأسنان"],
    ["وش اسوي بعد خلع الضرس", "خلع السن"],
    ["بكم تنظيف الاسنان", "تنظيف الأسنان"],
  ])("%s", async (text, heading) => {
    expect((await chat(text)).sources[0]).toContain(heading);
  });

  it.each(["هل تزرعون الأسنان؟", "فيه عندكم مواقف؟", "كم ساعه تاخذ الطريق لا جيت من بعيد", "وين موقعكم؟"])(
    "hands over: %s",
    async (text) => {
      const reply = await chat(text);
      expect(reply.sources).toEqual([]);
      expect(reply.text).toContain("موظف");
      expect(await unansweredQuestions()).toHaveLength(1);
    },
  );

  it("asks for the missing phone number instead of searching for a name", async () => {
    const reply = await chat("بكره الساعة 9 احجز", "سارة أحمد");
    expect(reply.text).toContain("رقم");
    expect(await unansweredQuestions()).toEqual([]);
  });

  it("does not book again when a number arrives after a booking", async () => {
    const reply = await chat("احجز بكره الساعة 9", "سارة 0500000000", "خالد 0500000001");
    expect(reply.confirmation).toBeUndefined();
    expect(await query("select id from bookings")).toHaveLength(1);
  });
});
