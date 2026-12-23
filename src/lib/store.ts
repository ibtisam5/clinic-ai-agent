import { randomUUID } from "node:crypto";
import { query } from "./db";
import { normalize } from "./text";

export type Booking = { id: string; slot: string; name: string; phone: string; service: string; createdAt: Date };
export type Handoff = { id: string; name: string; phone: string; reason: string; createdAt: Date };
export type Question = { id: string; text: string; count: number; lastAskedAt: Date };
export type Slot = { id: string; label: string };

const TIME_ZONE = "Asia/Riyadh";
const UTC_OFFSET = "+03:00";
const HOURS = ["09:00", "10:00", "11:00", "16:00", "17:00", "18:00", "19:00"];
const CLOSED_DAYS = [5, 6]; // Friday, Saturday
const DAYS_AHEAD = 14;

const slotDate = (slot: string) => new Date(`${slot.replace(" ", "T")}:00${UTC_OFFSET}`);

export function slotLabel(slot: string): string {
  return new Intl.DateTimeFormat("ar-u-nu-latn-ca-gregory", {
    timeZone: TIME_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  }).format(slotDate(slot));
}

export async function availableSlots(now = new Date()): Promise<Slot[]> {
  const taken = new Set(
    (await query<{ slot: string }>("select slot from bookings where not cancelled")).map((b) => b.slot),
  );
  const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });
  const slots: Slot[] = [];
  for (let i = 0; i < DAYS_AHEAD; i++) {
    const day = dayFormat.format(new Date(now.getTime() + i * 86_400_000));
    if (CLOSED_DAYS.includes(new Date(`${day}T00:00:00Z`).getUTCDay())) continue;
    for (const hour of HOURS) {
      const id = `${day} ${hour}`;
      if (slotDate(id) > now && !taken.has(id)) slots.push({ id, label: slotLabel(id) });
    }
  }
  return slots;
}

const newId = () => randomUUID().slice(0, 8).toUpperCase();

const BOOKING = `id, slot, name, phone, service, created_at as "createdAt"`;
const HANDOFF = `id, name, phone, reason, created_at as "createdAt"`;

export async function createBooking(
  input: Pick<Booking, "slot" | "name" | "phone" | "service">,
  now = new Date(),
): Promise<Booking | null> {
  if (!(await availableSlots(now)).some((slot) => slot.id === input.slot)) return null;
  // The unique index settles two visitors choosing the same slot at the same moment.
  const [booking] = await query<Booking>(
    `insert into bookings (id, slot, name, phone, service) values ($1, $2, $3, $4, $5)
     on conflict (slot) where not cancelled do nothing
     returning ${BOOKING}`,
    [newId(), input.slot, input.name, input.phone, input.service],
  );
  return booking ?? null;
}

export async function createHandoff(input: Pick<Handoff, "name" | "phone" | "reason">): Promise<Handoff> {
  const [handoff] = await query<Handoff>(
    `insert into handoffs (id, name, phone, reason) values ($1, $2, $3, $4) returning ${HANDOFF}`,
    [newId(), input.name, input.phone, input.reason],
  );
  return handoff;
}

/** Records a question the clinic's files could not answer. Repeats raise its count. */
export async function recordUnanswered(text: string): Promise<void> {
  await query(
    `insert into questions (id, key, text) values ($1, $2, $3)
     on conflict (key) do update set count = questions.count + 1, last_asked_at = now()`,
    [randomUUID(), normalize(text).slice(0, 500), text.slice(0, 500)],
  );
}

export async function upcomingBookings(now = new Date()): Promise<Booking[]> {
  const rows = await query<Booking>(`select ${BOOKING} from bookings where not cancelled order by slot`);
  return rows.filter((b) => slotDate(b.slot) >= now);
}

export const openHandoffs = () =>
  query<Handoff>(`select ${HANDOFF} from handoffs where not done order by created_at`);

export const unansweredQuestions = () =>
  query<Question>(
    `select id, text, count, last_asked_at as "lastAskedAt" from questions order by count desc, last_asked_at desc limit 100`,
  );

export const cancelBooking = (id: string) => query("update bookings set cancelled = true where id = $1", [id]);

export const completeHandoff = (id: string) => query("update handoffs set done = true where id = $1", [id]);

export const dismissQuestion = (id: string) => query("delete from questions where id = $1", [id]);
