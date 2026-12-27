import type { Metadata } from "next";
import Link from "next/link";
import { TIME_ZONE, UTC_OFFSET } from "@/lib/clinic-time";
import { openHandoffs, slotLabel, unansweredQuestions, upcomingBookings } from "@/lib/store";
import { cancelBookingAction, completeHandoffAction, dismissQuestionAction } from "./actions";
import { ActionButton, AutoRefresh } from "./controls";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "لوحة التحكم | عيادة ابتسامة", robots: { index: false } };

const format = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("ar-u-nu-latn-ca-gregory", { timeZone: TIME_ZONE, ...options });
const dayLabel = format({ weekday: "long", day: "numeric", month: "long" });
const timeLabel = format({ hour: "numeric", minute: "2-digit" });
const momentLabel = format({ day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });

const Phone = ({ number }: { number: string }) => (
  <a href={`tel:${number}`} dir="ltr">
    {number}
  </a>
);

export default async function Dashboard() {
  const [bookings, handoffs, questions] = await Promise.all([
    upcomingBookings(),
    openHandoffs(),
    unansweredQuestions(),
  ]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(new Date());
  const days = Map.groupBy(bookings, (b) => b.slot.slice(0, 10));

  return (
    <main className="board">
      <AutoRefresh />
      <header className="header">
        <div>
          <h1>لوحة التحكم</h1>
          <p>عيادة ابتسامة</p>
        </div>
      </header>
      <nav className="nav" aria-label="التنقل">
        <Link href="/">الرئيسية</Link>
      </nav>
      <div className="board-body">
        <p>
          المتبقي من مواعيد اليوم: <strong>{days.get(today)?.length ?? 0}</strong>، وطلبات التواصل المفتوحة:{" "}
          <strong>{handoffs.length}</strong>
        </p>

        <section>
          <h2>طلبات التواصل</h2>
          {!handoffs.length && <p className="empty">لا توجد طلبات مفتوحة.</p>}
          <ul>
            {handoffs.map((h) => (
              <li key={h.id}>
                <div>
                  <strong>{h.name}</strong> <Phone number={h.phone} />
                  <p>{h.reason}</p>
                  <p className="meta">{momentLabel.format(h.createdAt)}</p>
                </div>
                <ActionButton label="تم التواصل" action={completeHandoffAction.bind(null, h.id)} />
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2>المواعيد القادمة</h2>
          {!bookings.length && <p className="empty">لا توجد مواعيد قادمة.</p>}
          {[...days].map(([day, items]) => (
            <div key={day}>
              <h3>{dayLabel.format(new Date(`${day}T12:00:00${UTC_OFFSET}`))}</h3>
              <ul>
                {items.map((b) => (
                  <li key={b.id}>
                    <div>
                      <strong>{timeLabel.format(new Date(`${b.slot.replace(" ", "T")}:00${UTC_OFFSET}`))}</strong> {b.name}{" "}
                      <Phone number={b.phone} />
                      <p className="meta">
                        {b.service}، المرجع <bdi>{b.id}</bdi>
                      </p>
                    </div>
                    <ActionButton
                      label="إلغاء الموعد"
                      confirm={`إلغاء موعد ${b.name}، ${slotLabel(b.slot)}؟ لن يصل المراجع إشعار بذلك.`}
                      action={cancelBookingAction.bind(null, b.id)}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <section>
          <h2>أسئلة بلا إجابة</h2>
          <p className="meta">أضف إجاباتها إلى ملفات العيادة ليجيب عنها المساعد لاحقًا.</p>
          {!questions.length && <p className="empty">لا توجد أسئلة.</p>}
          <ul>
            {questions.map((q) => (
              <li key={q.id}>
                <div>
                  <p>{q.text}</p>
                  <p className="meta">عدد المرات: {q.count}</p>
                </div>
                <ActionButton label="إزالة" action={dismissQuestionAction.bind(null, q.id)} />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
