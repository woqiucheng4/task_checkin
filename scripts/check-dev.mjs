import { alignPrivateConfig, buildFingerprint, readJson } from "./dev-environment.mjs";

try {
  const root = process.cwd();
  const shared = await readJson(root, "project.config.json");
  const local = await readJson(root, "project.private.config.json");
  const expected = alignPrivateConfig(shared, local);
  if (JSON.stringify(expected) !== JSON.stringify(local)) {
    throw new Error("本机开发者工具配置与共享配置冲突，请执行 npm run build 后重开项目");
  }
  const previous = await readJson(root, "dist/ui-build.json");
  const current = await buildFingerprint(root);
  if (
    previous.schemaVersion !== current.schemaVersion ||
    previous.inputSha256 !== current.inputSha256
  ) {
    throw new Error("源码或构建配置已经变化，请执行 npm run build 刷新小程序");
  }
  if (previous.uiSha256 !== current.uiSha256) {
    throw new Error(
      "小程序构建文件缺失或已被修改，请执行 npm run build 重新生成，不要直接编辑 dist/",
    );
  }
  console.log(`配置与构建检查通过；基础库 ${shared.libVersion}；Node ${process.versions.node}`);
  console.log(`UI SHA256: ${current.uiSha256}`);
  console.log(
    "两台电脑还需使用相同开发者工具版本、模拟器机型和缩放；详见 README。此检查不读取模拟器的当前设置。",
  );
} catch (error) {
  console.error(`开发环境检查失败：${error.message}\n修复后运行 npm run build，再重新检查。`);
  process.exitCode = 1;
}
