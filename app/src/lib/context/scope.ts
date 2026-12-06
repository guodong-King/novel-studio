import { bookRoot } from "../store/library.ts";
import { partsOf, StoreError, withStudioReadScope } from "../store/paths.mjs";
import { block } from "./payload.ts";

// 来源必须是 studio 下的规范路径。磁盘读取另由 studioPath 逐级拒绝链接。
export function contextPath(book:string,file:string) {
  const root=book==="_shared"?"_shared":bookRoot(book);
  if(partsOf(file).join("/")!==file || !(file.startsWith(root+"/") || file.startsWith("_shared/")))
    throw new StoreError("上下文只能使用当前作品或共享目录的资料。");
  return file;
}
export function inBookContext<A extends unknown[],R>(build:(book:string,...args:A)=>R) {
  return (book:string,...args:A):R=>withStudioReadScope(bookRoot(book),()=>build(book,...args));
}
export function scopedBlock(book:string):typeof block {
  return (number,name,files,content,missing)=>block(number,name,files.map(f=>contextPath(book,f)),content,missing);
}
