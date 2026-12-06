import path from "node:path";
import { checkedPath, getPaths, StoreError } from "../store/paths.mjs";
import { saveVersionedFile } from "../store/index.ts";

export async function writeImportDoc(name: string, content: string) {
  if (!["痛点记录.md", "首次导入核对报告.md", "v2结构迁移核对报告.md", "v3迁移核对报告.md"].includes(name)) throw new StoreError("只能保存指定的导入文档。");
  const { root, data } = getPaths();
  await saveVersionedFile(await checkedPath(path.join(root, "docs"), name),
    await checkedPath(data, path.join("docs-history", name)), content);
}
