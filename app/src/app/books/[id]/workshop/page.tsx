import { WorkshopProgress } from "../../../../components/workshop";
import { workshopProgress } from "../../../../lib/workshop/progress";
import { bookView } from "../../../../lib/book-view";

export default async function WorkshopPage({params}:{params:Promise<{id:string}>}){
  const {id}=await params,{title}=await bookView(id);
  return <WorkshopProgress book={id} title={title} rows={await workshopProgress(id)}/>;
}
