import { createElement } from "react";
import type { Block } from "../lib/context/payload.ts";

export function SummaryWarning({block}:{block:Pick<Block,"selected"|"staleSummaries">}){
  if(!block.selected || !block.staleSummaries?.length)return null;
  return createElement("mark",{className:"stale-summary",role:"status"},
    "本块用到了待更新的摘要："+block.staleSummaries.join("、")+"。可先到记忆台账重新生成。");
}
