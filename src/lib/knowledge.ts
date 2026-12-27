import fs from "node:fs";
import path from "node:path";
import { tokenize } from "./text";

export type Section = { source: string; heading: string; body: string };

const CONTENT_DIR = path.join(process.cwd(), "content", "clinic");

/** Splits a Markdown file into one section per "## " heading. */
export function parseSections(markdown: string): Section[] {
  const source = /^# (.+)$/m.exec(markdown)?.[1].trim() ?? "";
  return markdown
    .replace(/\r\n/g, "\n")
    .split(/^## /m)
    .slice(1)
    .map((part) => {
      const [heading, ...body] = part.split("\n");
      return { source, heading: heading.trim(), body: body.join("\n").trim() };
    });
}

let cache: Section[] | undefined;

function loadSections(): Section[] {
  if (cache && process.env.NODE_ENV === "production") return cache;
  cache = fs
    .readdirSync(CONTENT_DIR)
    .filter((file) => file.endsWith(".md"))
    .sort()
    .flatMap((file) => parseSections(fs.readFileSync(path.join(CONTENT_DIR, file), "utf8")));
  return cache;
}

function matches(queryWord: string, word: string): boolean {
  if (queryWord === word) return true;
  if (queryWord.length >= 3 && word === `و${queryWord}`) return true; // "وفيزا" is "and Visa"
  const shorter = Math.min(queryWord.length, word.length);
  return shorter >= 4 && (word.startsWith(queryWord) || queryWord.startsWith(word));
}

// Words that appear all over a dental clinic's files say nothing about the topic on their own.
const GENERIC = new Set(tokenize("أسنان السن الضرس عيادة علاج جلسة طبيب"));

/**
 * The section that answers a question, or null when the match is too weak to trust.
 * Without a language model behind it, a wrong answer is worse than handing over to staff.
 */
export function findAnswer(question: string, sections = loadSections()): Section | null {
  const words = [...new Set(tokenize(question))].filter((word) => !GENERIC.has(word));
  if (!words.length) return null;
  const [best] = searchKnowledge(words.join(" "), 1, sections);
  if (!best) return null;
  const heading = tokenize(best.heading);
  if (words.some((word) => heading.some((w) => matches(word, w)))) return best;
  const body = tokenize(best.body);
  const found = words.filter((word) => body.some((w) => matches(word, w))).length;
  return found * 2 >= words.length ? best : null;
}

export const sectionByHeading = (heading: string) => loadSections().find((s) => s.heading === heading) ?? null;

/** Keyword search: rare words count more, and heading hits count more than body hits. */
export function searchKnowledge(query: string, limit = 3, sections = loadSections()): Section[] {
  const queryWords = [...new Set(tokenize(query))];
  const indexed = sections.map((section) => ({
    section,
    heading: tokenize(section.heading),
    body: tokenize(section.body),
  }));

  const scores = indexed.map(() => 0);
  for (const queryWord of queryWords) {
    const hits = indexed.map(({ heading, body }) =>
      heading.some((w) => matches(queryWord, w)) ? 3 : body.some((w) => matches(queryWord, w)) ? 1 : 0,
    );
    const found = hits.filter(Boolean).length;
    if (!found) continue;
    const rarity = Math.log(1 + sections.length / found);
    hits.forEach((hit, i) => (scores[i] += hit * rarity));
  }

  return indexed
    .map(({ section }, i) => ({ section, score: scores[i] }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ section }) => section);
}
