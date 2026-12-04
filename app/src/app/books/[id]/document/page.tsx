import { DocumentView } from "../../../../components/document-view";

export default async function BookDocument({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ file?: string | string[] }>;
}) {
  return <DocumentView book={(await params).id} file={(await searchParams).file} />;
}
