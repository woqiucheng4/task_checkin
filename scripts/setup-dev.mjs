import { constants } from "node:fs";
import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import { alignPrivateConfig, readJson, writeJsonIfChanged } from "./dev-environment.mjs";

try {
  const root = process.cwd();
  const shared = await readJson(root, "project.config.json");
  const local = await readJson(root, "project.private.config.json", true);
  const next = alignPrivateConfig(shared, local);
  // Validate every config before making changes. Existing cloud settings stay byte-for-byte intact.
  await readJson(root, ".task-checkin.local.json", true);
  await readJson(root, ".task-checkin.local.example.json");
  try {
    await copyFile(
      join(root, ".task-checkin.local.example.json"),
      join(root, ".task-checkin.local.json"),
      constants.COPYFILE_EXCL,
    );
    console.log("已从示例初始化 .task-checkin.local.json");
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  if (await writeJsonIfChanged(root, "project.private.config.json", next)) {
    console.log(
      `已对齐本机开发者工具配置，基础库 ${shared.libVersion}；保留个人编译入口。重开项目使配置生效。`,
    );
  }
} catch (error) {
  console.error(`开发环境初始化失败：${error.message}`);
  process.exitCode = 1;
}
