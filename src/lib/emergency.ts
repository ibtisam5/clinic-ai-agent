import { normalize } from "./text";

const SWALLOW_OR_BREATHE = "(ال|بال|لل)?[ايتن]?ت?(بلع|تنفس)(ي|ه)?";
const CANNOT = "(ما|م|مو|مب|مش|ماني|لا|ماقدر|مقدر|مااقدر|ماقادر|غير|صعوبه|بصعوبه|صعب|يصعب|ضيق|ضيقه|مشكله)";

// All patterns run on normalized text. A false alarm costs a needless warning, a miss could cost much more.
const LIFE_THREATENING = [
  new RegExp(`(^| )[وب]?${CANNOT}( (اقدر|قادر|قادره|اعرف|استطيع|يقدر|تقدر|يستطيع|عارف|في|ب|علي|عن|ان))* ${SWALLOW_OR_BREATHE}( |$)`),
  new RegExp(`(^| )[وب]?${SWALLOW_OR_BREATHE} (صار |صاير |عندي )?(صعب|بصعوبه|ضيق|ضايق|مقطوع)`),
  /(تورم|ورم|انتفاخ|تضخم)( \S+){0,2} (التنفس|البلع|تنفسي|بلعي|حلقي|الحلق|رقبتي)/,
  // "نفس" alone also means "same", as in "the same day", so it needs a clear context.
  /(ضيق|ضيقه|صعوبه) (في )?(ال|بال)?نفس|(اخذ|اسحب|التقط) نفس|نفسي (ضايق|ضيق|مقطوع|ينقطع|يضيق)/,
  /اختنق|مختنق|اختناق|بختنق/,
];
const SWELLING = /ورم|وارم|تضخم|متضخم|انتفاخ|انتفخ|منتفخ|منفوخ|خراج|صديد/;
const PAIN =
  /يوجع|توجع|وجع|موجوع|[يت]عور|[يت]المني|(?<!(بدون|بلا|بدونه) )(^| )[وب]?الم( |$)|انكسر|مكسور|(طاح|طاحت|سقط|وقع|انخلع) (سن|ضرس)/;
// "Does whitening hurt?" asks about a service. It does not describe a symptom.
const ASKS_IF_IT_HURTS = /^هل \S+( \S+)? ([يت]وجع|[يت]عور|[يت]الم|مؤلم|فيه الم)$/;
const BLEEDING = /نزيف|[يت]نزف|انزف|دم (ما|مو|لا) [يو]/;
const EXTRACTION = /[خق]لع/;

export type Urgency = "life-threatening" | "swelling" | "pain" | null;

/** Whether the visitor asks what medicine to take. Telling us what they already take is not such a question. */
export function asksForMedicine(text: string): boolean {
  const words = normalize(text);
  return (
    /(^| )[وب]?(ال|لل)?(دواء|دوا|ادويه|علاج|مسكن|مسكنات|مضاد|مضادات|حبوب|حبه|بنادول|بروفين|ايبوبروفين|باراسيتامول|اموكسيسيلين|اوجمنتين|فولتارين)( |$)/.test(words) &&
    /(^| )(وش|ويش|ايش|شنو|شو|ما|ماذا|اي|هل|ممكن|اقدر|ينفع|يصلح|كم|عادي|تنصح\S*|انصح\S*|اوصف\S*|توصف\S*|اعطني|عطني|ابي|ابغي|اريد|ابا)( |$)/.test(words) &&
    (!/علاج/.test(words) || /(اخذ|اخذه|استخدم|استعمل|اوصف|اشرب)/.test(words))
  );
}

/** Whether an unanswered message may still describe a symptom, so the reply should carry a warning. */
export const mentionsMouthOrBody = (text: string) =>
  /سن|ضرس|ضروس|لث|فك|خد|وجه|حلق|لسان|شف[هات]|دم|بلع|تنفس|حراره|حمي|بنج/.test(normalize(text));

/** How urgent a described symptom is. This routes the visitor and is not a diagnosis. */
export function urgency(text: string): Urgency {
  const words = normalize(text);
  if (LIFE_THREATENING.some((pattern) => pattern.test(words))) return "life-threatening";
  if (SWELLING.test(words)) return "swelling";
  if (/ا?لم (شديد|قوي)|وجع (شديد|قوي)/.test(words)) return "pain";
  if (ASKS_IF_IT_HURTS.test(words)) return null;
  // The after-extraction instructions already cover ordinary pain and bleeding.
  if ((PAIN.test(words) || BLEEDING.test(words)) && !EXTRACTION.test(words)) return "pain";
  return null;
}
