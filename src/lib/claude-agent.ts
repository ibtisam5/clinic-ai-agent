import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { TIME_ZONE } from "./clinic-time";
import { searchKnowledge } from "./knowledge";
import { availableSlots, createBooking, createHandoff, recordUnanswered, slotLabel } from "./store";
import type { AgentReply, ChatMessage } from "./types";

const SYSTEM = `أنت مساعد خدمة العملاء في "عيادة ابتسامة" لطب الأسنان، وتتحدث مع المراجعين مباشرة.

- أجب بالعربية الواضحة وباختصار. إذا كتب المراجع بلغة أخرى فأجب بلغته. اكتب نصًا عاديًا دون تنسيق Markdown، لأن الواجهة لا تعرضه.
- معلومات العيادة (الأسعار، السياسات، الدوام، التعليمات) مصدرها أداة search_knowledge فقط. ابحث قبل الإجابة، وإذا لم تجد المعلومة فقل ذلك واعرض التحويل إلى موظف.
- لا تشخّص ولا تصف أدوية. اقترح موعد كشف، وفي حالة تورم يؤثر على التنفس أو البلع وجّه المراجع إلى الطوارئ فورًا.
- للحجز: اعرض المواعيد بأداة list_slots، ثم اجمع الاسم ورقم الجوال والخدمة. لا تستدعِ book_appointment إلا بعد أن يختار المراجع موعدًا محددًا. لا تقل إن الحجز تم إلا إذا نجحت الأداة.
- الواجهة تعرض نتائج list_slots كأزرار تحت ردك، فلا تكرر قائمة المواعيد في النص.
- للتحويل إلى موظف: اجمع الاسم ورقم الجوال ثم استخدم request_human.
- لا يمكنك إلغاء موعد أو تعديله. اشرح السياسة واعرض التحويل إلى موظف.`;

const phone = z.string().regex(/^\+?\d{8,15}$/).describe("Phone number, Latin digits only, no spaces");

export async function runClaudeAgent(messages: ChatMessage[]): Promise<AgentReply> {
  const result: AgentReply = { text: "", sources: [], slots: [] };

  const tools = [
    betaZodTool({
      name: "search_knowledge",
      description: "Search the clinic's documents: services, prices, policies, opening hours and care instructions.",
      inputSchema: z.object({ query: z.string().describe("Arabic keywords") }),
      run: async ({ query }) => {
        const sections = searchKnowledge(query, 4);
        for (const s of sections) {
          const source = `${s.source}: ${s.heading}`;
          if (!result.sources.includes(source)) result.sources.push(source);
        }
        if (!sections.length) await recordUnanswered(query);
        return sections.length ? JSON.stringify(sections) : "No matching section.";
      },
    }),
    betaZodTool({
      name: "list_slots",
      description: "List free appointment slots. Pass a date to see one day, or omit it for the nearest slots.",
      inputSchema: z.object({ date: z.string().optional().describe("YYYY-MM-DD") }),
      run: async ({ date }) => {
        result.slots = (await availableSlots())
          .filter((s) => !date || s.id.startsWith(date))
          .slice(0, 7);
        return result.slots.length ? JSON.stringify(result.slots) : "No free slots.";
      },
    }),
    betaZodTool({
      name: "book_appointment",
      description: "Book a slot the visitor has chosen. Fails if the slot is no longer free.",
      inputSchema: z.object({
        slot: z.string().describe("Slot id from list_slots, e.g. 2026-01-04 10:00"),
        name: z.string().min(2),
        phone,
        service: z.string(),
      }),
      run: async (input) => {
        const booking = await createBooking(input);
        if (!booking) throw new Error("This slot is not available. List the slots again.");
        result.slots = [];
        result.confirmation = { kind: "booking", id: booking.id, detail: slotLabel(booking.slot) };
        return JSON.stringify({ booked: true, id: booking.id, time: slotLabel(booking.slot) });
      },
    }),
    betaZodTool({
      name: "request_human",
      description: "Ask a staff member to contact the visitor.",
      inputSchema: z.object({ name: z.string().min(2), phone, reason: z.string() }),
      run: async (input) => {
        const handoff = await createHandoff(input);
        result.confirmation = { kind: "handoff", id: handoff.id, detail: "طلب تواصل مع موظف" };
        return JSON.stringify({ recorded: true, id: handoff.id });
      },
    }),
  ];

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, dateStyle: "full" }).format(new Date());
  const final = await new Anthropic().beta.messages.toolRunner({
    model: "claude-opus-5-6",
    max_tokens: 16000,
    max_iterations: 8,
    output_config: { effort: "low" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [
      { type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } },
      { type: "text", text: `تاريخ اليوم: ${today}` },
    ],
    tools,
    messages: messages.map((m) => ({ role: m.role, content: m.text })),
  });

  result.text = final.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("")
    .trim();
  if (final.stop_reason !== "end_turn" || !result.text) {
    result.text = result.confirmation
      ? "تم تسجيل طلبك. التفاصيل أدناه."
      : "تعذر إكمال الرد. أعد صياغة سؤالك، أو اطلب التحويل إلى موظف.";
  }
  return result;
}
