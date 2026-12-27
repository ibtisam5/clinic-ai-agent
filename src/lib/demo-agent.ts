import { asksForMedicine, mentionsMouthOrBody, urgency } from "./emergency";
import { findAnswer, sectionByHeading, type Section } from "./knowledge";
import { asksForClosedDay, matchSlots } from "./slot-request";
import { availableSlots, createBooking, createHandoff, recordUnanswered, slotLabel, type Slot } from "./store";
import { latinDigits, normalize } from "./text";
import type { AgentReply, ChatMessage } from "./types";

const SLOT = /\d{4}-\d{2}-\d{2} \d{2}:\d{2}/;
const PHONE = /\+?\d{8,15}/;
const BOOKED = "تم حجز موعدك";
const HANDED_OVER = "سجلت طلبك";
const CHOSEN = "اخترت ";
const CONTACT_REQUEST = "اكتب اسمك ورقم جوالك";
const SLOT_OFFER = "اختر ";

// Questions whose wording rarely matches the files, mapped to the section that answers them.
// They are tested in order against normalized text.
const TOPICS: [RegExp, string][] = [
  [/الغي|الغاء|كنسل|تاجيل|(^| )(ا|ن)?اجل (ال)?موعد|اغير (ال)?موعد/, "إلغاء الموعد أو تأجيله"],
  [/تاخرت|اتاخر|تاخير|التاخر/, "التأخر عن الموعد"],
  [/قبل (لا |ما |ان )?(اوصل|اجي|احضر|اروح|الزياره|الموعد)/, "قبل الزيارة"],
  [/تفتح|تقفل|تسكر|تشتغل|تداوم|مفتوح|دوام/, "أوقات الدوام"],
];
const NEEDS_BOOKING = /مسبق|(بدون|بلا) (موعد|حجز)|(لازم|يلزم|يحتاج|ضروري) (\S+ )?(موعد|حجز|احجز)/;
const GO_TO_HOSPITAL =
  "توجّه الآن إلى أقرب طوارئ مستشفى أو اتصل بالإسعاف. صعوبة التنفس أو البلع تحتاج إلى رعاية عاجلة، فلا تنتظر موعدًا في العيادة.";

const NO_PRESCRIPTION = "لا أستطيع وصف دواء أو تشخيص الحالة. الطبيب يحدد المناسب لك بعد الكشف.";

const HANDOFF_OFFER = `${CONTACT_REQUEST} وسيتواصل معك موظف`;

const reply = (text: string, extra: Partial<AgentReply> = {}): AgentReply => ({ text, sources: [], slots: [], ...extra });

const nextSlots = async () => (await availableSlots()).slice(0, 6);

const answer = (section: Section, extra: Partial<AgentReply> = {}) =>
  reply(section.body, { sources: [`${section.source}: ${section.heading}`], ...extra });

/** What a phone number in the last message is for: the latest chosen slot or handoff offer. */
async function pendingRequest(history: ChatMessage[]): Promise<{ slot: string } | { reason: string } | null> {
  for (let i = history.length - 1; i >= 0; i--) {
    const { role, text } = history[i];
    if (role !== "assistant") continue;
    if (text.startsWith(BOOKED) || text.startsWith(HANDED_OVER)) return null; // already completed
    // Read the slot from our own confirmation, so "tomorrow" keeps its meaning after midnight.
    // A slot taken meanwhile is no longer listed, and booking the empty id fails as it should.
    if (text.startsWith(CHOSEN)) return { slot: (await availableSlots()).find((s) => text.includes(s.label))?.id ?? "" };
    if (text.includes(HANDOFF_OFFER)) return { reason: history[i - 1]?.text ?? "" };
  }
  return null;
}

const choose = (slot: Slot) => reply(`${CHOSEN}${slot.label}. لتأكيد الحجز، ${CONTACT_REQUEST} في رسالة واحدة.`);

/** The emergency section, with slots at the requested time when the message names one. */
async function urgentAnswer(message: string): Promise<AgentReply> {
  const requested = matchSlots(message, await availableSlots())?.slots.slice(0, 6);
  const slots = requested?.length ? requested : await nextSlots();
  const section = sectionByHeading("الحالات الطارئة");
  return section ? answer(section, { slots }) : reply(`هذه حالة تحتاج إلى طبيب. ${HANDOFF_OFFER}.`, { slots });
}

function contactName(text: string): string {
  return text
    .replace(PHONE, " ")
    .replace(/(^|\s)و?(الاسم|اسمي|انا|أنا|رقمي|رقم|الجوال|جوالي|الهاتف|هاتفي|هو|و)(?=[\s:،,]|$)/g, " ")
    .replace(/[^\p{L}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Free, rule-based stand-in for Claude. It uses the same knowledge, calendar and replies format. */
export async function runDemoAgent(messages: ChatMessage[]): Promise<AgentReply> {
  const message = latinDigits(messages[messages.length - 1].text);
  const history = messages.slice(0, -1);
  const words = normalize(message);

  // Checked before anything else: no booking or answer matters more.
  const urgent = urgency(message);
  if (urgent === "life-threatening") return reply(GO_TO_HOSPITAL);

  const chosen = SLOT.exec(message)?.[0];
  if (chosen) {
    const slot = (await availableSlots()).find((s) => s.id === chosen);
    if (!slot) {
      return reply("هذا الموعد لم يعد متاحًا. اختر موعدًا آخر:", { slots: await nextSlots() });
    }
    return choose(slot);
  }

  const phone = PHONE.exec(message)?.[0];
  const pending = phone ? await pendingRequest(history) : null;
  if (phone && pending) {
    const name = contactName(message);
    if (!name) return reply("وصلني الرقم. اكتب اسمك مع الرقم في رسالة واحدة من فضلك.");
    if ("slot" in pending) {
      const booking = await createBooking({ slot: pending.slot, name, phone, service: "كشف" });
      if (!booking) return reply("هذا الموعد لم يعد متاحًا. اختر موعدًا آخر:", { slots: await nextSlots() });
      return reply(`${BOOKED} يا ${name}. نراك في العيادة.`, {
        confirmation: { kind: "booking", id: booking.id, detail: slotLabel(booking.slot) },
      });
    }
    const handoff = await createHandoff({ name, phone, reason: pending.reason });
    return reply(`${HANDED_OVER}، وسيتواصل معك موظف الاستقبال خلال الدوام.`, {
      confirmation: { kind: "handoff", id: handoff.id, detail: "طلب تواصل مع موظف" },
    });
  }

  if (asksForMedicine(message)) {
    const advice = await urgentAnswer(message);
    return { ...advice, text: `${NO_PRESCRIPTION}\n\n${advice.text}` };
  }
  if (urgent === "swelling") return urgentAnswer(message);

  if (/موظف|استقبال|شخص حقيقي|اكلم احد/.test(words)) return reply(`بالتأكيد. ${HANDOFF_OFFER} خلال الدوام.`);

  if (NEEDS_BOOKING.test(words)) {
    const section = sectionByHeading("هل يلزم موعد مسبق؟");
    if (section) return answer(section, { slots: await nextSlots() });
  }
  const topic = TOPICS.find(([pattern]) => pattern.test(words))?.[1];
  const topicSection = topic && sectionByHeading(topic);
  if (topicSection) return answer(topicSection);

  const lastReply = history.at(-1)?.text ?? "";
  const wantsBooking = /حجز|موعد|مواعيد|يناسب/.test(words);
  if (wantsBooking || lastReply.includes(SLOT_OFFER) || lastReply.startsWith(CHOSEN)) {
    const request = matchSlots(message, await availableSlots());
    if (urgent && !request) return urgentAnswer(message);
    if (request?.hasHour && request.slots.length === 1) return choose(request.slots[0]);
    if (request?.slots.length) return reply("هذه المواعيد المتاحة في الوقت الذي ذكرته. اختر ما يناسبك:", { slots: request.slots.slice(0, 7) });
    if (request && asksForClosedDay(message)) {
      return reply("العيادة مغلقة يومي الجمعة والسبت. اختر من أقرب المواعيد المتاحة:", { slots: await nextSlots() });
    }
    if (request) return reply("لا يوجد موعد متاح في هذا الوقت. اختر من أقرب المواعيد:", { slots: await nextSlots() });
    if (wantsBooking) return reply("هذه أقرب المواعيد المتاحة. اختر ما يناسبك:", { slots: await nextSlots() });
  }

  if (urgent) return urgentAnswer(message);

  const afterExtraction = /(^| )(بعد (ال)?[خق]لع|[خق]لعت)/.test(words) && sectionByHeading("تعليمات بعد خلع السن");
  if (afterExtraction) return answer(afterExtraction);

  const section = findAnswer(message.replace(/قلع/g, "خلع"));
  if (section) return answer(section);

  if (/^(السلام|سلام|مرحبا|اهلا|هلا|صباح|مساء)/.test(words)) {
    return reply("أهلًا بك في عيادة ابتسامة. اسألني عن الخدمات والأسعار والدوام، أو اطلب حجز موعد.");
  }
  if (lastReply.includes(CONTACT_REQUEST) && words.split(" ").length <= 4) {
    return reply("أحتاج إلى رقم جوالك أيضًا. اكتب الاسم والرقم في رسالة واحدة من فضلك.");
  }
  await recordUnanswered(messages[messages.length - 1].text);
  const warning = mentionsMouthOrBody(message)
    ? "\n\nإذا كان لديك تورم أو نزيف لا يتوقف أو صعوبة في التنفس أو البلع، فتوجّه إلى أقرب طوارئ مستشفى."
    : "";
  return reply(`لا أجد إجابة مؤكدة عن هذا في معلومات العيادة. ${HANDOFF_OFFER} للإجابة عن سؤالك.${warning}`);
}
