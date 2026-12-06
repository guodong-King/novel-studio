import { DocumentView } from "../../../../components/document-view";

export default async function BookDocument({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ entry?:string;file?: string | string[] }>;
}) {
  return <DocumentView book={(await params).id} entry={(await searchParams).entry} file={(await searchParams).file} />;
}
