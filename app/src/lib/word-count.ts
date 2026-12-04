const frontMatter = /^\uFEFF?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const endOfStory = /^ {0,3}##[ \t]+(?:自检|与节拍的偏差|反馈问题|反馈结果)(?:[ \t]+#+)?[ \t]*\r?$/m;
const word = /[A-Za-zＡ-Ｚａ-ｚ\p{Nd}]+|\p{Script=Han}|(?!\p{ASCII})\p{P}/gu;

export function countStoryWords(scene: string): number {
  const withoutHeader = scene.replace(frontMatter, "");
  const end = withoutHeader.search(endOfStory);
  const story = end === -1 ? withoutHeader : withoutHeader.slice(0, end);
  return story.match(word)?.length ?? 0;
}
