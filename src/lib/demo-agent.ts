import { searchKnowledge } from "./knowledge";
import { availableSlots, createBooking, createHandoff, recordUnanswered, slotLabel } from "./store";
import { latinDigits, normalize } from "./text";
import type { AgentReply, ChatMessage } from "./types";

const SLOT = /\d{4}-\d{2}-\d{2} \d{2}:\d{2}/;
const PHONE = /\+?\d{8,15}/;
const HANDOFF_OFFER = "اكتب اسمك ورقم جوالك وسيتواصل معك موظف";

const reply = (text: string, extra: Partial<AgentReply> = {}): AgentReply => ({ text, sources: [], slots: [], ...extra });

const nextSlots = async () => (await availableSlots()).slice(0, 6);

/** What a phone number in the last message is for: the latest chosen slot or handoff offer. */
function pendingRequest(history: ChatMessage[]): { slot: string } | { reason: string } | null {
  for (let i = history.length - 1; i >= 0; i--) {
    const { role, text } = history[i];
    const slot = role === "user" && SLOT.exec(latinDigits(text))?.[0];
    if (slot) return { slot };
    if (role === "assistant" && text.includes(HANDOFF_OFFER)) return { reason: history[i - 1]?.text ?? "" };
  }
  return null;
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

  const chosen = SLOT.exec(message)?.[0];
  if (chosen) {
    if (!(await availableSlots()).some((s) => s.id === chosen)) {
      return reply("هذا الموعد لم يعد متاحًا. اختر موعدًا آخر:", { slots: await nextSlots() });
    }
    return reply(`اخترت ${slotLabel(chosen)}. لتأكيد الحجز، اكتب اسمك ورقم جوالك في رسالة واحدة.`);
  }

  const phone = PHONE.exec(message)?.[0];
  const pending = phone ? pendingRequest(history) : null;
  if (phone && pending) {
    const name = contactName(message);
    if (!name) return reply("وصلني الرقم. اكتب اسمك مع الرقم في رسالة واحدة من فضلك.");
    if ("slot" in pending) {
      const booking = await createBooking({ slot: pending.slot, name, phone, service: "كشف" });
      if (!booking) return reply("هذا الموعد لم يعد متاحًا. اختر موعدًا آخر:", { slots: await nextSlots() });
      return reply(`تم حجز موعدك يا ${name}. نراك في العيادة.`, {
        confirmation: { kind: "booking", id: booking.id, detail: slotLabel(booking.slot) },
      });
    }
    const handoff = await createHandoff({ name, phone, reason: pending.reason });
    return reply("سجلت طلبك، وسيتواصل معك موظف الاستقبال خلال الدوام.", {
      confirmation: { kind: "handoff", id: handoff.id, detail: "طلب تواصل مع موظف" },
    });
  }

  if (/موظف|استقبال|شخص حقيقي|اكلم احد/.test(words)) return reply(`بالتأكيد. ${HANDOFF_OFFER} خلال الدوام.`);

  const asksAboutPolicy = /الغاء|الغي|تاجيل|اجل|تاخر|تاخير|سياس/.test(words);
  if (/حجز|موعد|مواعيد/.test(words) && !asksAboutPolicy) {
    return reply("هذه أقرب المواعيد المتاحة. اختر ما يناسبك:", { slots: await nextSlots() });
  }

  const [section] = searchKnowledge(message, 1);
  if (section) return reply(section.body, { sources: [`${section.source}: ${section.heading}`] });

  if (/^(السلام|سلام|مرحبا|اهلا|هلا|صباح|مساء)/.test(words)) {
    return reply("أهلًا بك في عيادة ابتسامة. اسألني عن الخدمات والأسعار والدوام، أو اطلب حجز موعد.");
  }
  await recordUnanswered(messages[messages.length - 1].text);
  return reply(`لا أجد إجابة مؤكدة عن هذا في معلومات العيادة. ${HANDOFF_OFFER} للإجابة عن سؤالك.`);
}
