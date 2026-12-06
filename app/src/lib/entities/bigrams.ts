// FTS5 以相邻两个 Unicode 字符为一个词，标点也可以检索。
export function bigrams(text:string){
  const chars=Array.from(text),tokens:string[]=[];
  for(let i=1;i<chars.length;i++)tokens.push("u"+chars[i-1].codePointAt(0)!.toString(16)+"x"+chars[i].codePointAt(0)!.toString(16));
  return tokens.join(" ");
}
