"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

export function ActionButton({ label, confirm, action }: { label: string; confirm?: string; action: () => Promise<void> }) {
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        startTransition(async () => {
          try {
            await action();
          } catch {
            setFailed(true);
          }
        });
      }}
    >
      {failed ? "تعذر الحفظ، أعد المحاولة" : label}
    </button>
  );
}

/** Picks up new bookings and requests while the page stays open. */
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 20_000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
