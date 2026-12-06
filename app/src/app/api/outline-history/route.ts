import { apiError, jsonBody, inputText } from "../../../lib/http";
import { listHistory, readHistory } from "../../../lib/store";
import { snapshotFor } from "../../../lib/outline/planning";
import { lookup,front } from "../../../lib/outline/tree";
import { editNode } from "../../../lib/outline/edit";

function target(req:Request){
  const q=new URL(req.url).searchParams,s=snapshotFor(q.get("book")??"",q.get("snapshot")??"");
  const node=lookup(s,q.get("key")??"");
  return {s,node,path:s.root+"/"+node.file,version:q.get("version")};
}
export async function GET(req:Request){
  try{
    const {path,node,version}=target(req);
    return Response.json(version?{content:front(await readHistory(path,version)).rest,current:{content:node.body,revision:""}}:
      {versions:await listHistory(path)});
  }catch(e){return apiError(e);}
}
export async function POST(req:Request){
  try{
    const {s,node}=target(req),b=await jsonBody(req),version=inputText(b.version);
    await editNode(s,node.key,{op:"edit",version});
    return Response.json({content:front(await readHistory(s.root+"/"+node.file,version)).rest,revision:""});
  }catch(e){return apiError(e);}
}
