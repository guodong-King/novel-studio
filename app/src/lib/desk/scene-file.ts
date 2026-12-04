import { listDir } from "../store/index.ts";
import { bookRoot } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";
import { sceneNumber } from "./format.ts";

export async function findSceneFile(book:string,id:string,list=listDir) {
  const [ch,no]=sceneNumber(id), base=bookRoot(book)+"/正文";
  const prefix=String(ch).padStart(3,"0")+"-"+no+"_";
  for(const dir of await list(base)){
    if(!dir.isDirectory() || !/^第\d+卷$/.test(dir.name))continue;
    const folder=base+"/"+dir.name;
    const found=(await list(folder)).find(f=>f.isFile() && f.name.startsWith(prefix) && f.name.endsWith(".md"));
    if(found)return folder+"/"+found.name;
  }
  throw new StoreError("找不到这个场景，请先采用本章的节拍。");
}

