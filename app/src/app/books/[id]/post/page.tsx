import { notFound } from "next/navigation";
import { bookView } from "../../../../lib/book-view";
import { readSettings,resolveModel } from "../../../../lib/model/settings";
import { savedAudit } from "../../../../lib/postwrite/workflow";
import { postPurposes,type PostPurpose } from "../../../../lib/postwrite/formats";
import { PostWorkbench } from "../../../../components/post-workbench";

export default async function PostPage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{purpose?:string;chapter?:string;scene?:string}>}){
  const {id}=await params,q=await searchParams,purpose=q.purpose as PostPurpose,chapter=Number(q.chapter),scene=q.scene??"";
  if(!postPurposes.includes(purpose)||!Number.isSafeInteger(chapter)||chapter<1||!scene.startsWith(chapter+"-"))notFound();
  const [{meta,title},settings,saved]=await Promise.all([bookView(id),readSettings(),purpose==="按章审校"?savedAudit(id,scene):null]);
  const model=resolveModel(settings,purpose,meta);
  return <PostWorkbench key={[id,purpose,chapter,scene].join("/")} book={id} title={title} purpose={purpose} chapter={chapter} scene={scene}
    defaultMethod={settings.审校方式.按章审校} defaults={model} saved={saved} codexModel={resolveModel(settings,purpose,{}, "codex").model}/>;
}
