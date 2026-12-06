import type { ReactNode } from "react";
import { RevealSync } from "../../../components/reveal-sync";
import { TopBar } from "../../../components/top-bar";
import { bookView } from "../../../lib/book-view";

export const dynamic = "force-dynamic";
export default async function BookLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const {id}=await params;
  const { title,meta } = await bookView(id);
  return <><TopBar currentWork={`当前作品：《${title}》`} book={id} patrol={Number(meta.记忆版本)===3}/><RevealSync book={id}/>{children}</>;
}
