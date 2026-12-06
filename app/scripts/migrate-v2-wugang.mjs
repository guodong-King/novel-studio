import { migrateWugang } from "../src/lib/migrate-v2/index.ts";

try {
  const {placed,archived,missing}=await migrateWugang();
  console.log("《雾港》M6-a 迁移完成。已归位 "+placed+" 行，仅存归档 "+archived+" 行，找不到去处 "+missing.length+" 行。\n核对报告：docs/v2结构迁移核对报告.md");
} catch (error) {
  console.error(error.message);
  process.exitCode=1;
}
