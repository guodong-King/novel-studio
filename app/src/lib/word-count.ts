const frontMatter = /^\uFEFF?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const reviewHeading = /^ {0,3}##[ \t]+(自检|与节拍的偏差|反馈问题|反馈结果)(?:[ \t]+#+)?[ \t]*\r?$/gm;
export const headings = ["自检", "与节拍的偏差", "反馈问题", "反馈结果"] as const;

export function reviewSections(text: string, stored = false) {
  const matches = [...text.matchAll(reviewHeading)];
  // 场景以固定四节收尾。格式不完整的候选原文可能也含同名标题，它们仍是正文。
  const tail = matches.slice(-headings.length);
  return stored && tail.map(m => m[1]).join("/") === headings.join("/") ? tail : matches;
}
const word = /[A-Za-zＡ-Ｚａ-ｚ\p{Nd}]+|\p{Script=Han}|(?!\p{ASCII})\p{P}/gu;

export function splitFrontMatter(scene: string) {
  const header = scene.match(frontMatter)?.[0] ?? "";
  return { header, rest: scene.slice(header.length) };
}

export function storyBody(scene: string) {
  const withoutHeader = splitFrontMatter(scene).rest;
  const end = reviewSections(withoutHeader, true)[0]?.index;
  return withoutHeader.slice(0, end).replace(/^(?:[ \t]*\r?\n)+|(?:\r?\n[ \t]*)+$/g, "");
}

export function countStoryWords(scene: string): number {
  return countBodyWords(storyBody(scene));
}

export function countBodyWords(body: string): number {
  return body.match(word)?.length ?? 0;
}
