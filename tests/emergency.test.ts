import { beforeEach, describe, expect, it } from "vitest";
import { query } from "../src/lib/db";
import { runDemoAgent } from "../src/lib/demo-agent";
import { availableSlots } from "../src/lib/store";

const ask = (text: string) => runDemoAgent([{ role: "user", text }]);

beforeEach(async () => {
  await query("truncate bookings, handoffs, questions, rate_limits");
});

describe("emergencies in demo mode", () => {
  it.each([
    "خدي وارم وما اقدر ابلع",
    "ما اقدر اتنفس زين من الورم",
    "مو قادرة أتنفس",
    "ماقدر ابلع ريقي",
    "عندي صعوبة في البلع",
    "عندي صعوبة بالتنفس بعد الخلع",
    "ضيق تنفس بعد البنج",
    "أتنفس بصعوبة",
    "احس اني اختنق",
    "عندي ضيق نفس",
    "ما اقدر اخذ نفس",
    "التورم واصل حلقي",
    "ابي موعد بكره الساعة 9 ما اقدر ابلع",
  ])("sends to hospital without offering slots: %s", async (text) => {
    const reply = await ask(text);
    expect(reply.text).toMatch(/^توجّه الآن إلى أقرب طوارئ/);
    expect(reply.slots).toEqual([]);
  });

  it.each([
    "قلعت سني اشعر بالم شديد وتضخم",
    "خلعت سني واشعر بالم شديد وتضخم",
    "عندي تضخم بعد القلع",
    "وجهي منتفخ",
    "خلعت ضرسي امس وتورم وجهي",
    "ابي موعد ضرسي يوجعني ووجهي متورم",
    "ابي موعد ضرسي يوجعني",
    "خلعت ضرسي وفيه ألم شديد",
    "سني انكسر",
    "لثتي تنزف",
    "ضرسي ذابحني الم",
    "سناني تعورني",
    "طاح سني من ضربة",
    "الدم ما يوقف",
  ])("warns and offers slots: %s", async (text) => {
    const reply = await ask(text);
    expect(reply.sources[0]).toContain("الحالات الطارئة");
    expect(reply.slots.length).toBeGreaterThan(0);
  });

  it.each([
    ["بعد خلع الضرس عندي نزيف ما يوقف", "بعد خلع السن"],
    ["قلعت ضرسي وش اسوي", "بعد خلع السن"],
    ["كم سعر تنظيف الأسنان؟", "تنظيف الأسنان"],
    ["ما أوقات الدوام؟", "أوقات الدوام"],
    ["كم سعر قلع السن", "خلع"],
    ["هل التبييض يوجع؟", "تبييض"],
  ])("is not alarmed by: %s", async (text, heading) => {
    const reply = await ask(text);
    expect(reply.sources[0]).toContain(heading);
    expect(reply.sources[0]).not.toContain("الطارئة");
  });

  it.each(["ابي نفس الموعد", "لا نفس اليوم ما يناسبني ابي موعد"])("still books: %s", async (text) => {
    const reply = await ask(text);
    expect(reply.text).not.toContain("طوارئ");
    expect(reply.slots.length).toBeGreaterThan(0);
  });

  it.each([
    "ضرسي يعورني من يومين ومتورم، وش الدواء اللي آخذه؟",
    "وش المسكن المناسب لألم الضرس",
    "هل آخذ مضاد حيوي؟",
    "كم حبة بنادول اقدر آخذ",
    "ممكن توصف لي علاج استخدمه للالتهاب",
  ])("does not prescribe: %s", async (text) => {
    const reply = await ask(text);
    expect(reply.text).toMatch(/^لا أستطيع وصف دواء/);
    expect(reply.text).toContain("طوارئ");
    expect(reply.sources[0]).toContain("الحالات الطارئة");
    expect(reply.slots.length).toBeGreaterThan(0);
  });

  it("puts the hospital ahead of a medicine question", async () => {
    expect((await ask("ما اقدر ابلع وش الدواء اللي آخذه")).text).toMatch(/^توجّه الآن/);
  });

  it.each(["كم سعر علاج العصب", "ابي علاج عصب", "هل عندكم علاج اطفال"])("treatment is not medicine: %s", async (text) => {
    expect((await ask(text)).text).not.toContain("وصف دواء");
  });

  it.each(["ضرسي يعورني", "وجهي متورم"])("knows the word in: %s", async (text) => {
    expect((await ask(text)).sources[0]).toContain("الحالات الطارئة");
  });

  it("adds a warning when it does not understand a message about the mouth", async () => {
    expect((await ask("ولدي بلع سنه")).text).toContain("طوارئ");
    expect((await ask("فيه عندكم مواقف؟")).text).not.toContain("طوارئ");
  });

  it("puts the hospital ahead of completing a booking", async () => {
    const [slot] = await availableSlots();
    const choice = await ask(`أريد موعد (${slot.id})`);
    const reply = await runDemoAgent([
      { role: "user", text: `أريد موعد (${slot.id})` },
      { role: "assistant", text: choice.text },
      { role: "user", text: "سارة 0500000000 ما اقدر اتنفس" },
    ]);
    expect(reply.text).toContain("طوارئ");
    expect(await query("select id from bookings")).toEqual([]);
  });
});
