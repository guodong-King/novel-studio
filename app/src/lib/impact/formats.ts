import { StoreError } from "../store/paths.mjs";

import { categories,type ImpactItem } from "./types.ts";

export function keywords(source:string){
  const important=[...source.matchAll(/(?:[RFL]\d+|L∞)|[“「《"]([^”」》"\n]{2,30})[”」》"]/g)].map(m=>m[1]??m[0]);
  const text=source.replace(/^[＋－] /gm,"");
  const words=Array.from(new Intl.Segmenter("zh",{granularity:"word"}).segment(text))
    .filter(w=>w.isWordLike && w.segment.length>=2 && !/^(可以|不能|必须|一个|所有|这个|发生|如果|不再|之前|之后|已经|需要|只能|他们)$/.test(w.segment)).map(w=>w.segment);
  const phrases=text.split(/[\s，。；！？：、|“”「」]+/).filter(s=>s.length>=4 && s.length<=18);
  return [...new Set([...important,...words,...phrases])].slice(0,18);
}
export function parseImpact(raw:string):ImpactItem[]{
  let data:unknown;
  try{data=JSON.parse(raw.trim().replace(/^\x60{3}json\s*|\s*\x60{3}$/g,""));}catch{throw new StoreError("没有读出完整的影响清单，请重新分析。");}
  if(!data || typeof data!=="object" || Array.isArray(data))throw new StoreError("影响清单应分为五类。");
  return categories.flatMap(category=>{
    const rows=(data as Record<string,unknown>)[category];
    if(!Array.isArray(rows))throw new StoreError("影响清单缺少："+category);
    return rows.map(r=>{
      if(!r || typeof r.编号!=="string" || !r.编号.trim() || typeof r.影响!=="string" || !r.影响.trim() ||
        typeof r.引文!=="string" || (category==="正文场景" && (!/^\d+-\d+$/.test(r.编号)||!r.引文.trim())))
        throw new StoreError(category+"有条目缺少编号、影响说明或正文引文。");
      return {category,ref:r.编号.trim(),impact:r.影响.trim(),quote:r.引文.trim()};
    });
  });
}
