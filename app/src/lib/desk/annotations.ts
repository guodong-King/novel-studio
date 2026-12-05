import { locate } from "./proposals.ts";

/** start 是换行统一为 LF 后的 UTF-16 偏移，与浏览器 Range 一致；原文才是定位依据。 */
export interface Annotation { id:number; start:number|null; text:string; opinion:string; rejectedProposal?:string }
export type AnnotationChange =
  | { kind:"add"; start:number; text:string; opinion:string }
  | { kind:"edit"; id:number; opinion:string }
  | { kind:"delete"; id:number };
export interface LocatedAnnotation extends Annotation { at:number }

export function locateAnnotations(body:string, annotations:Annotation[]):LocatedAnnotation[] {
  const manuscript=body.replace(/\r\n/g,"\n");
  return annotations.map(note=>{
    const text=note.text.replace(/\r\n/g,"\n");
    const hint=note.start;
    const matchesHint=text.length>0 && hint!==null && Number.isSafeInteger(hint) && hint>=0 && manuscript.startsWith(text,hint);
    return {...note,text,at:matchesHint ? hint : locate(manuscript,text)};
  });
}

/** 切成不相交的文本片段。即使批注交叉或嵌套，每个原文字也只渲染一次。 */
export function annotationSegments(text:string, notes:LocatedAnnotation[]) {
  const located=notes.filter(n=>n.at>=0);
  const breaks=[...new Set([0,text.length,...located.flatMap(n=>[n.at,n.at+n.text.length])])].sort((a,b)=>a-b);
  return breaks.slice(1).map((end,i)=>{
    const start=breaks[i];
    const covering=located.filter(n=>n.at<=start && end<=n.at+n.text.length);
    return {start,text:text.slice(start,end),ids:covering.map(n=>n.id),
      ends:covering.filter(n=>n.at+n.text.length===end).map(n=>n.id)};
  });
}
