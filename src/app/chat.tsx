"use client";

import { useEffect, useRef, useState } from "react";
import type { AgentReply, ChatMessage } from "@/lib/types";

type Turn = ChatMessage & Partial<Omit<AgentReply, "text">>;

const SUGGESTIONS = ["كم سعر تنظيف الأسنان؟", "ما أوقات الدوام؟", "أريد حجز موعد", "ما سياسة إلغاء الموعد؟"];
const HISTORY_LIMIT = 31; // odd, so the history sent always starts with a user message

export function Chat({ demo }: { demo: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [left, setLeft] = useState<Turn[]>([]); // the conversation to return to from the home view
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (turns.length) end.current?.scrollIntoView({ block: "end" });
  }, [turns, busy, error]);

  // A completed booking or request is saved on the server, so "back" must not appear to undo it.
  const canGoBack = turns.length ? !turns[turns.length - 1].confirmation : left.length > 0;

  function goHome() {
    setLeft(turns);
    setTurns([]);
    setDraft("");
    setError("");
  }

  /** From home, reopens the conversation. Inside it, removes the last question and its answer. */
  function goBack() {
    setTurns(turns.length ? turns.slice(0, -2) : left);
    setLeft([]);
    setError("");
  }

  async function send(raw: string) {
    const text = raw.trim();
    if (!text || busy) return;
    const next: Turn[] = [...turns, { role: "user", text }];
    setTurns(next);
    setLeft([]);
    setDraft("");
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next.slice(-HISTORY_LIMIT).map(({ role, text }) => ({ role, text })) }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setTurns([...next, { role: "assistant", ...(body as AgentReply) }]);
    } catch (cause) {
      // Take the unanswered message back out so user and assistant turns keep alternating.
      setTurns(turns);
      setDraft(text);
      setError(cause instanceof Error && !(cause instanceof TypeError) ? cause.message : "تعذر الاتصال بالخادم. حاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <header className="header">
        <div>
          <h1>عيادة ابتسامة</h1>
          <p>الأحد إلى الخميس، 9 إلى 12 صباحًا و4 إلى 8 مساءً</p>
        </div>
        {demo && <span className="badge">وضع تجريبي</span>}
      </header>

      {(turns.length > 0 || left.length > 0) && (
        <nav className="nav" aria-label="التنقل">
          {turns.length > 0 && (
            <button type="button" disabled={busy} onClick={goHome}>
              الرئيسية
            </button>
          )}
          {canGoBack && (
            <button type="button" disabled={busy} onClick={goBack}>
              {turns.length ? "رجوع" : "العودة إلى المحادثة"}
            </button>
          )}
        </nav>
      )}

      <section className="log" aria-live="polite" aria-label="المحادثة">
        {turns.length === 0 && (
          <div className="welcome">
            <h2>كيف نساعدك اليوم؟</h2>
            <p>اسأل عن الخدمات والأسعار، أو احجز موعدًا مباشرة من هنا.</p>
            <div className="choices">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => send(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((turn, i) => (
          <article key={i} className={`turn ${turn.role}`}>
            <p className="bubble" dir="auto">
              {turn.role === "user" ? turn.text.replace(/ \(\d{4}-\d{2}-\d{2} \d{2}:\d{2}\)$/, "") : turn.text}
            </p>
            {turn.confirmation && (
              <dl className="ticket">
                <dt>{turn.confirmation.kind === "booking" ? "موعدك" : "طلبك"}</dt>
                <dd>{turn.confirmation.detail}</dd>
                <dt>الرقم المرجعي</dt>
                <dd dir="ltr">{turn.confirmation.id}</dd>
              </dl>
            )}
            {!!turn.slots?.length && (
              <div className="choices">
                {turn.slots.map((slot) => (
                  <button
                    key={slot.id}
                    type="button"
                    disabled={busy || i !== turns.length - 1}
                    onClick={() => send(`أريد موعد ${slot.label} (${slot.id})`)}
                  >
                    {slot.label}
                  </button>
                ))}
              </div>
            )}
            {!!turn.sources?.length && <p className="sources">المصدر: {turn.sources.join("، ")}</p>}
          </article>
        ))}
        {busy && <p className="typing">يكتب الرد…</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div ref={end} />
      </section>

      <p className="notice">العيادة خيالية وهذا الموقع للعرض، فلا تكتب بيانات شخصية حقيقية.</p>
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          send(draft);
        }}
      >
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="اكتب سؤالك هنا"
          aria-label="رسالتك"
          maxLength={1000}
          autoComplete="off"
        />
        <button type="submit" disabled={busy || !draft.trim()}>
          إرسال
        </button>
      </form>
    </main>
  );
}
