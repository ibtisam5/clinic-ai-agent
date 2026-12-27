const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

export function latinDigits(text: string): string {
  return text.replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
}

/** Unifies Arabic spelling variants so that "الأسنان" and "الاسنان" match. */
export function normalize(text: string): string {
  return latinDigits(text)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const STOP_WORDS = new Set(
  normalize(
    "ما ماذا هل كم كيف متى اين وين ايش وش شنو من الى على عن في مع او و هو هي هذا هذه انا انت عندكم لديكم عندي لدي يوجد فيه اريد ابغى ابي ممكن لو سمحت السلام عليكم مرحبا سعر اسعار بكم تكلفة يمكن اذا قبل بعد كل خلال لا لم مو ليس لسه شي شيء اعمل اعمله اسوي ساعه الساعه دقيقه يوم اليوم بكره غدا الحين الان اوصل تمام جميل طيب شكرا",
  ).split(" "),
);

export function tokenize(text: string): string[] {
  return normalize(text)
    .split(" ")
    .filter((word) => word && !STOP_WORDS.has(word))
    .map((word) => {
      const stem = word.replace(/^(وال|بال|كال|فال|لل|ال)/, "");
      return stem.length >= 3 ? stem : word;
    })
    .filter((word) => word.length >= 2);
}
