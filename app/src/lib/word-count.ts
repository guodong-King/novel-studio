const frontMatter = /^\uFEFF?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const endOfStory = /^ {0,3}##[ \t]+(?:自检|与节拍的偏差|反馈问题|反馈结果)(?:[ \t]+#+)?[ \t]*\r?$/m;
const word = /[A-Za-zＡ-Ｚａ-ｚ\p{Nd}]+|\p{Script=Han}|(?!\p{ASCII})\p{P}/gu;

export function splitFrontMatter(scene: string) {
  const header = scene.match(frontMatter)?.[0] ?? "";
  return { header, rest: scene.slice(header.length) };
}

export function storyBody(scene: string) {
  const withoutHeader = splitFrontMatter(scene).rest;
  const end = withoutHeader.search(endOfStory);
  return (end === -1 ? withoutHeader : withoutHeader.slice(0, end)).replace(/^(?:[ \t]*\r?\n)+|(?:\r?\n[ \t]*)+$/g, "");
}

export function countStoryWords(scene: string): number {
  return storyBody(scene).match(word)?.length ?? 0;
}
