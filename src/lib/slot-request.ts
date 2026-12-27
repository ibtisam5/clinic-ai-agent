import { TIME_ZONE } from "./clinic-time";
import type { Slot } from "./store";
import { latinDigits, normalize } from "./text";

const WEEKDAYS: [RegExp, number][] = [
  [/(^| )(ل|ب)?(الاحد|يوم احد)( |$)/, 0],
  [/اثنين|الاتنين/, 1],
  [/ثلاثاء|الثلاثا|الثلوث/, 2],
  [/اربعاء|الاربعا( |$)|الربوع/, 3],
  [/خميس/, 4],
  [/الجمعه|يوم جمعه/, 5],
  [/السبت|يوم سبت/, 6],
];

// Longer names first: "احدعشر" must not be read as part of another number.
const HOUR_WORDS: [RegExp, number][] = [
  [/احدعشر|احد عشر|حداشر|احدي عشر|الحاديه عشر/, 11],
  [/(^| )(ال)?(تسعه?|تاسعه)( |$)/, 9],
  [/(^| )(ال)?(عشره?|عاشره)( |$)/, 10],
  [/(^| )(ال)?(اربعه?|رابعه)( |$)/, 4],
  [/(^| )(ال)?(خمسه?|خامسه)( |$)/, 5],
  [/(^| )(ال)?(سته?|سادسه)( |$)/, 6],
  [/(^| )(ال)?(سبعه?|سابعه)( |$)/, 7],
];

const dayOfWeek = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

function requestedDay(words: string, now: Date): (day: string) => boolean {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });
  const inDays = (n: number) => format.format(new Date(now.getTime() + n * 86_400_000));
  const tomorrow = "(ل|ب|و)?(بكره|بكرا|باكر|غدا|الغد|غد)( |$)";
  if (new RegExp(`(^| )بعد ${tomorrow}`).test(words)) return (day) => day === inDays(2);
  if (new RegExp(`(^| )${tomorrow}`).test(words)) return (day) => day === inDays(1);
  if (/(^| )(ل|ب)?(اليوم|الليله)( |$)/.test(words)) return (day) => day === inDays(0);
  const weekday = WEEKDAYS.find(([pattern]) => pattern.test(words))?.[1];
  if (weekday === undefined) return () => true;
  // The nearest such day, or the next one when today is that day and has no slots left.
  return (day) => dayOfWeek(day) === weekday;
}

/** Whether the first day a message refers to is a day the clinic is closed (Friday or Saturday). */
export function asksForClosedDay(text: string, now = new Date()): boolean {
  const anyDay = requestedDay(normalize(text), now);
  if (anyDay("")) return false;
  const format = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });
  for (let n = 0; n < 7; n++) {
    const day = format.format(new Date(now.getTime() + n * 86_400_000));
    if (anyDay(day)) return [5, 6].includes(dayOfWeek(day));
  }
  return false;
}

/**
 * Finds the free slots a message like "بكره الساعه 9" refers to.
 * Returns null when the message names no day or time.
 */
export function matchSlots(text: string, slots: Slot[], now = new Date()): { slots: Slot[]; hasHour: boolean } | null {
  const raw = latinDigits(text).replace(/(صباح|مساء) (الخير|النور)/g, " ");
  const words = normalize(raw);

  const digits =
    /ساع[هة]\s*(\d{1,2})(?::(\d{2}))?(?!\d)/.exec(raw) ??
    /(?<!\d)(\d{1,2})(?::(\d{2}))?\s*(?=(?:ص|م)(?:\s|$)|(?:ال)?صب[اح]|(?:ال)?مسا|العصر|المغرب|الليل)/.exec(raw);
  const spoken = /ساعه/.test(words) ? HOUR_WORDS.find(([pattern]) => pattern.test(words))?.[1] : undefined;
  const hour = digits ? Number(digits[1]) : spoken;
  const minute = digits?.[2] ?? "00";

  const morning = /صباح|الصبح|\d ص( |$)/.test(words);
  const evening = /مساء|المسا( |$)|العصر|المغرب|الليل( |$)|\d م( |$)/.test(words);

  const anyDay = requestedDay(words, now);
  const namesDay = !anyDay("");
  if (!namesDay && hour === undefined && !morning && !evening) return null;

  const matching = slots.filter(({ id }) => {
    const slotHour = Number(id.slice(11, 13));
    if (!anyDay(id.slice(0, 10))) return false;
    if (morning !== evening && morning !== slotHour < 12) return false;
    return hour === undefined || (slotHour % 12 === hour % 12 && id.slice(14) === minute);
  });
  // A weekday can match twice in two weeks. Keep the nearest one.
  const nearest = namesDay ? matching.filter((s) => s.id.slice(0, 10) === matching[0].id.slice(0, 10)) : matching;
  return { slots: nearest, hasHour: hour !== undefined };
}
