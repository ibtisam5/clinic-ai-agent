import { z } from "zod";

export const ChatRequest = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().trim().min(1).max(4000) }))
    .min(1)
    .max(40)
    .refine((m) => m[0]?.role === "user" && m[m.length - 1].role === "user"),
});

export type ChatMessage = z.infer<typeof ChatRequest>["messages"][number];

export type AgentReply = {
  text: string;
  sources: string[];
  slots: { id: string; label: string }[];
  confirmation?: { kind: "booking" | "handoff"; id: string; detail: string };
};
