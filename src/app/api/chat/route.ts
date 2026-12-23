import Anthropic from "@anthropic-ai/sdk";
import { runClaudeAgent } from "@/lib/claude-agent";
import { runDemoAgent } from "@/lib/demo-agent";
import { visitorKey, withinLimit } from "@/lib/rate-limit";
import { ChatRequest } from "@/lib/types";

export const maxDuration = 60;

const MESSAGES_PER_VISITOR = 30; // every 10 minutes
const dailyLimit = () => Number(process.env.CLAUDE_DAILY_MESSAGES) || 200;

const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const parsed = ChatRequest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("الرسالة فارغة أو أطول من المسموح.", 400);

  try {
    const { messages } = parsed.data;
    const claude = process.env.AGENT_MODE === "claude";
    if (!(await withinLimit(`visitor:${visitorKey(request.headers)}`, MESSAGES_PER_VISITOR, 600))) {
      return fail("أرسلت رسائل كثيرة. حاول بعد عشر دقائق.", 429);
    }
    // Claude is billed per use, so all visitors together share a daily ceiling.
    if (claude && !(await withinLimit("claude", dailyLimit(), 86_400))) {
      return fail("اكتمل عدد رسائل اليوم. حاول غدًا.", 429);
    }
    const reply = claude ? await runClaudeAgent(messages) : await runDemoAgent(messages);
    return Response.json(reply);
  } catch (error) {
    console.error(error);
    if (error instanceof Anthropic.AuthenticationError) return fail("مفتاح Claude API غير صحيح. راجع ملف ‎.env.local", 500);
    if (error instanceof Anthropic.RateLimitError) return fail("الضغط مرتفع الآن. حاول بعد دقيقة.", 429);
    return fail("تعذر الرد الآن. حاول مرة أخرى.", 500);
  }
}
