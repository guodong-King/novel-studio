"use client";
import { usePathname } from "next/navigation";
import { TopBar } from "../components/top-bar";

export default function LibraryError({ reset }: { reset: () => void }) {
  const path = usePathname();
  const location = path.startsWith("/shared") ? "共享文档库（所有作品共用）" :
    path.startsWith("/books/") ? "作品文档库 · " + path.split("/")[2] : "书架";
  return <><TopBar currentWork={location} /><main className="panel">
    <h1>暂时打不开这一页</h1><p>请确认文件夹仍在原处，并且里面的文件可以打开。</p>
    <button onClick={reset}>重新读取</button>
  </main></>;
}
