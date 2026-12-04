import path from "node:path";
import { fileURLToPath } from "node:url";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { makeFiles, names } from "../../src/lib/import/wugang.ts";

const project = fileURLToPath(new URL("../../../",import.meta.url));
let original;
export async function initialStudio(root) {
  // 测试需要导入时的四章，不复制作者持续写作中的正文或章表。
  if (!original) {
    const sources = {};
    for (const [key, candidates] of Object.entries(names)) {
      const file = candidates.length === 2 ? "docs/"+candidates[1] : "import/"+candidates[0];
      sources[key] = {path:file,text:await readFile(path.join(project,file),"utf8")};
    }
    original = makeFiles(sources).out;
  }
  await cp(path.join(project,"studio/_shared"),path.join(root,"studio/_shared"),{
    recursive:true,filter:f=>path.basename(f)!=="模型设置.yaml",
  });
  await cp(path.join(project,"import"),path.join(root,"studio/books/wugang/归档"),{recursive:true});
  for (const [rel,text] of original) {
    if (!rel.startsWith("studio/books/wugang/")) continue;
    const target=path.join(root,rel);
    await mkdir(path.dirname(target),{recursive:true});
    await writeFile(target,text,"utf8");
  }
}

