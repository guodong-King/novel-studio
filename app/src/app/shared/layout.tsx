import type { ReactNode } from "react";
import { TopBar } from "../../components/top-bar";

export const dynamic = "force-dynamic";
export default function SharedLayout({ children }: { children: ReactNode }) {
  return <><TopBar currentWork="共享文档库（所有作品共用）" />{children}</>;
}
