import { migrateWugangV3 } from "../src/lib/migrate-v3/index.ts";
try {
  const result=await migrateWugangV3();
  console.log(result.already?"《雾港》已完成 v3 迁移，本次没有改动任何文件。":
    `《雾港》迁移完成。原事实 ${result.total} = 版本化事实 ${result.facts} + 故事时间来源 ${result.moved}。冲突 ${result.conflicts.length} 项，待确认 ${result.pending} 项。见 docs/v3迁移核对报告.md。`);
} catch(error){console.error(error.message);process.exitCode=1;}
