export const references:Record<string,[string,string][]> = {
  写作助手:[
    ["范文库、设定稿、大纲","范文库、设定/ 下的文件、大纲"],
    ["本书《设定工坊稿》为准，硬规则","本书设定/ 下的文件为准，设定/硬规则.md 中的硬规则"],
  ],
  局部修改:[["设定稿和硬规则","设定/ 下的文件和设定/硬规则.md 中的硬规则"]],
  按章审校:[
    ["本书设定稿（含人物卡、硬规则、谜团揭示表）","设定/ 下的文件（含人物/ 下的人物卡、硬规则.md、谜团揭示.yaml）及全书与本部大纲"],
    ["设定稿人物卡","设定/人物/ 下的人物卡"],
  ],
  记忆抽取:[["本书设定稿","设定/ 下的文件及全书与本部大纲"]],
  规则回写:[
    ["本书设定稿全文","设定/ 下的文件全文及全书与本部大纲"],
    ["（`设定/` 下的文件）","（`设定/` 下的文件，含子目录）"],
    ["本书设定稿：<文件名>","本书设定稿：<相对设定/ 的路径，如 人物/人物名.md>"],
  ],
};
export function updateTemplate(name:string,source:string) {
  for (const [before,after] of references[name]) {
    if (!source.includes(before)) throw Error("模板指代与预期不符："+name+" / "+before);
    source=source.replace(before,after);
  }
  return source;
}
