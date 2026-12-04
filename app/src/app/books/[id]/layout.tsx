import type { ReactNode } from "react";
import { TopBar } from "../../../components/top-bar";
import { bookView } from "../../../lib/book-view";

export const dynamic = "force-dynamic";
export default async function BookLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { title } = await bookView((await params).id);
  return <><TopBar currentWork={`当前作品：《${title}》`} />{children}</>;
}
