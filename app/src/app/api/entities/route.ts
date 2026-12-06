import { apiError,inputText,jsonBody } from "../../../lib/http";
import { proposeRename,reviewRename,commitRename } from "../../../lib/entities/rename";
import { StoreError } from "../../../lib/store/paths.mjs";

export async function POST(request:Request){
  try{
    const b=await jsonBody(request),book=inputText(b.book);
    if(b.action==="propose")return Response.json(await proposeRename(book,inputText(b.oldName),inputText(b.newName)));
    const id=inputText(b.id);
    if(b.action==="review")return Response.json(reviewRename(book,id,b.selected as number[],b.renameCard===true));
    if(b.action==="commit")return Response.json(await commitRename(book,id,inputText(b.token)));
    throw new StoreError("请选择实体页上的操作。");
  }catch(e){return apiError(e);}
}
