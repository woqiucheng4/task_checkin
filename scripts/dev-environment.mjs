import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

// These fields are also written to the private config because DevTools gives it priority.
const privateSettingKeys = new Set([
  "skylineRenderEnable",
  "compileHotReLoad",
  "lazyloadPlaceholderEnable",
  "preloadBackgroundData",
  "ignoreDevUnusedFiles",
  "useStaticServer",
  "coverView",
]);

export async function readJson(root, file, optional = false) {
  try {
    const value = JSON.parse(await readFile(join(root, file), "utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("必须是 JSON 对象");
    }
    return value;
  } catch (error) {
    if (optional && error.code === "ENOENT") return {};
    throw new Error(`${file}: ${error.message}`, { cause: error });
  }
}

export function alignPrivateConfig(shared, local) {
  if (
    local.setting !== undefined &&
    (!local.setting || typeof local.setting !== "object" || Array.isArray(local.setting))
  ) {
    throw new Error("project.private.config.json: setting 必须是 JSON 对象");
  }
  const next = { ...local, libVersion: shared.libVersion, setting: { ...local.setting } };
  for (const key of Object.keys(shared)) {
    if (!["libVersion", "setting", "condition", "projectname"].includes(key)) delete next[key];
  }
  for (const [key, value] of Object.entries(shared.setting)) {
    if (privateSettingKeys.has(key)) next.setting[key] = value;
    else delete next.setting[key];
  }
  return next;
}

export async function writeJsonIfChanged(root, file, value) {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  let current;
  try {
    current = await readFile(join(root, file), "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (text === current) return false;
  await writeFile(join(root, file), text);
  return true;
}

async function filesUnder(root, directory) {
  const result = [];
  for (const item of await readdir(join(root, directory), { withFileTypes: true })) {
    if (item.name === "node_modules") continue;
    const path = directory ? `${directory}/${item.name}` : item.name;
    if (item.isDirectory()) result.push(...(await filesUnder(root, path)));
    else if (item.isFile()) result.push(path);
  }
  return result;
}

async function hashFiles(root, files) {
  const hash = createHash("sha256");
  for (const file of files.sort()) {
    let content = await readFile(join(root, file));
    if (/\.(?:ts|mjs|js|json|wxss|wxml|wxs|css|svg|map)$/.test(file)) {
      content = Buffer.from(content.toString("utf8").replace(/\r\n/g, "\n"));
    }
    // Include both filenames and content digests to detect additions and removals.
    hash.update(`${file}\0${createHash("sha256").update(content).digest("hex")}\n`);
  }
  return hash.digest("hex");
}

export async function buildFingerprint(root) {
  const inputs = [
    "package.json",
    "package-lock.json",
    "project.config.json",
    "tsconfig.json",
    "tsconfig.build.json",
  ];
  for (const dir of ["miniprogram", "src", "scripts", "cloudfunctions"]) {
    inputs.push(...(await filesUnder(root, dir)));
  }
  const miniRoot = join(root, "dist/miniprogram");
  const allOutputs = await filesUnder(miniRoot, "");
  if (!allOutputs.includes("config/env.js")) {
    throw new Error("缺少小程序运行环境 config/env.js，请执行 npm run build");
  }
  const outputs = allOutputs.filter((file) => file !== "config/env.js");
  return {
    schemaVersion: 1,
    inputSha256: await hashFiles(root, inputs),
    uiSha256: await hashFiles(miniRoot, outputs),
  };
}

export async function writeBuildFingerprint(root) {
  const fingerprint = await buildFingerprint(root);
  await writeJsonIfChanged(root, "dist/ui-build.json", fingerprint);
  return fingerprint;
}
