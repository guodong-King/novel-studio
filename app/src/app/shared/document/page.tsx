import { DocumentView } from "../../../components/document-view";

export default async function SharedDocument({ searchParams }: { searchParams: Promise<{ file?: string | string[] }> }) {
  return <DocumentView book={null} file={(await searchParams).file} />;
}
