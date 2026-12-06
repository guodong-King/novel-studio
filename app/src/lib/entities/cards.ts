import { readText } from "../store/index.ts";

export function nameOf(file:string){return file.split("/").at(-1)!.replace(/\.md$/i,"");}
export function characterFiles(files:string[]){return files.filter(f=>/\/设定\/人物\/[^/]+\.md$/i.test(f));}
// “其他.md”按人物表的行拆卡，选中老周不能把老钱整张卡一起发送。
export async function characterCards(files:string[],shared=new Set<string>()){
  const groups=await Promise.all(characterFiles(files).map(async file=>{
    const text=await readText(file),name=nameOf(file);
    if(name==="其他"||shared.has(file)){
      const lines=text.split(/\r?\n/);
      const header=lines.findIndex(l=>/^\s*\|\s*人物\s*\|/.test(l));
      if(header>=0){
        const records=[];
        for(const line of lines.slice(header+2)){
          if(!/^\s*\|/.test(line))break;
          const [,person,role]=line.split("|").map(c=>c.replace(/\*/g,"").trim());
          if(person)records.push({file,name:person,full:[lines[header],lines[header+1],line].join("\n"),summary:person+"："+(role||"身份待补")});
        }
        if(records.length)return records;
      }
    }
    return [{file,name,full:text,summary:identity(file,text)}];
  }));
  return groups.flat();
}
function identity(file:string,text:string){
  const name=nameOf(file),explicit=text.match(/^\s*(?:[-*]\s*)?(?:身份|职业)[：:]\s*(.+)$/m)?.[1];
  if(explicit)return name+"："+explicit.trim();
  const rows=text.split(/\r?\n/).filter(l=>/^\s*\|/.test(l)).map(l=>l.split("|").map(c=>c.replace(/\*/g,"").trim()));
  const named=rows.filter(c=>c[1]&&c[2]&&(name==="其他"?!/^(人物|[-: ]+)$/.test(c[1]):c[1].includes(name)));
  if(named.length)return named.map(c=>c[1]+"："+c[2]).join("\n");
  return name+"："+(text.split(/\r?\n/).map(l=>l.trim()).find(l=>l&&!/^[>#|`~-]/.test(l))?.slice(0,90)??"身份待补");
}
