import { parse } from "yaml";
export function missingInBeats(beats:string[],required:string[]){
  const included=new Set<string>();
  for(const raw of beats){
    try{
      const value=parse(raw)?.必须包含;
      const text=typeof value==="string"?value:JSON.stringify(value??"");
      for(const m of text.matchAll(/(?<![A-Za-z0-9_])F\d+(?![A-Za-z0-9_])/g))included.add(m[0]);
    }catch{/* 编辑到一半的节拍不算已包含。 */}
  }
  return required.filter(id=>!included.has(id));
}
