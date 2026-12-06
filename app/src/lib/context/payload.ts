export type Purpose = "生成正文" | "起草节拍" | "局部修改" | "反馈结果";
export interface Block {
  required?:boolean; summaryNotes?:string[]; staleSummaries?:string[];
  number: number; name: string; sources: string[]; text: string; chars: number; tokens: number; selected: boolean; missing: string[];
}
export function chars(text: string) { return Array.from(text).length; }
export function estimate(text: string) {
  const ascii = text.match(/[\x00-\x7f]/g)?.length ?? 0;
  return Math.ceil(chars(text) - ascii + ascii / 4);
}
export function block(number: number, name: string, sources: string[], content: string, missing: string[] = []): Block {
  const text = number === 1 ? content : `==== 第${number}块：${name}（来源：${sources.join("、") || "本次指令"}）====\n${content}`;
  return { number, name, sources, text, chars: chars(text), tokens: estimate(text), selected: true, missing };
}

export function connectionBlocks() {
  return [block(1,"连接测试",[],"只按要求回答。"),block(10,"测试要求",[],"请只回复：连接正常")];
}

// 预览、CLI 标准输入和 API 内容块共用这一份序列化。换行归到后一块。
export function payload(blocks: Block[]) {
  const system = blocks.find(b => b.selected && b.number === 1)?.text ?? "";
  const parts = blocks.filter(b => b.selected && b.number !== 1).map((b, i) => ({
    number: b.number, text: (i ? "\n\n" : "") + b.text,
  }));
  const input = parts.map(p => p.text).join("");
  return { system, input, parts, chars: chars(system) + chars(input), tokens: estimate(system) + estimate(input) };
}

