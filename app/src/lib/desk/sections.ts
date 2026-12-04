import { headings, reviewSections } from "../word-count.ts";

export function readSections(text: string, stored = false) {
  const matches = reviewSections(text, stored);
  const body = text.slice(0, matches[0]?.index ?? text.length).trim();
  const notes = Object.fromEntries(matches.map((m, i) => [m[1], text.slice(m.index! + m[0].length, matches[i + 1]?.index).trim()]));
  return { body, notes, names: matches.map(m => m[1]) };
}
export function splitCandidate(text: string) {
  const { body, notes, names } = readSections(text);
  if (names.join("/") !== headings.slice(0, 3).join("/"))
    return { body: text, notes: {} as Record<string, string>, warning: "输出格式不完整，已将完整输出保留在正文。" };
  return { body, notes, warning: "" };
}

