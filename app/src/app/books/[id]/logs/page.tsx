import { CallLogs } from "../../../../components/call-logs";
export default async function Logs({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{log?:string}>}) {
  const {id}=await params;
  return <main className="stack"><a href={"/books/"+id+"/desk"}>← 写作台</a><h1>调用日志</h1>
    <CallLogs book={id} base={"/books/"+id+"/logs"} logKey={(await searchParams).log}/></main>;
}

