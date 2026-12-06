import { pendingBlind } from "../../../../lib/desk/blind";
import { blindProgress } from "../../../../lib/desk/blind-records";
import { WritingDesk } from "../../../../components/writing-desk";
import { bookView } from "../../../../lib/book-view";
import { deskIndex, getScene } from "../../../../lib/desk";
import { readSettings, preferredChannel } from "../../../../lib/model/settings";

export default async function Desk({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{chapter?:string;scene?:string}>}) {
  const {id}=await params, query=await searchParams;
  const [{title,meta},chapters,settings]=await Promise.all([bookView(id),deskIndex(id),readSettings()]);
  const requested=Number(query.chapter);
  const chapter=Number.isSafeInteger(requested) && requested>0 ? requested : Math.max(0,...chapters.map(c=>c.chapter))+1;
  const scenes=chapters.find(c=>c.chapter===chapter)?.scenes ?? [];
  const scene=scenes.find(s=>s.id===query.scene) ?? scenes[0];
  const preferred=preferredChannel(settings,meta);
  return <WritingDesk key={id+"/"+chapter+"/"+scene?.id} book={id} title={title} chapters={chapters} chapter={chapter} initial={scene?await getScene(id,scene.id):null}
    codexModel={preferred==="codex"&&meta.写作型号?String(meta.写作型号):settings.Codex型号}
    preferred={preferred} progress={await blindProgress(id)} blind={scene?await pendingBlind(id,scene.id):null}/>;
}

