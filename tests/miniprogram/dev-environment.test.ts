import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const script = resolve(import.meta.dirname, "../../scripts/setup-dev.mjs");
const checkScript = resolve(import.meta.dirname, "../../scripts/check-dev.mjs");
const environmentModule = pathToFileURL(
  resolve(import.meta.dirname, "../../scripts/dev-environment.mjs"),
).href;
const roots: string[] = [];
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "checkin dev 中文-"));
  roots.push(root);
  writeFileSync(
    join(root, "project.config.json"),
    JSON.stringify({
      libVersion: "3.17.2",
      miniprogramRoot: "dist/miniprogram/",
      setting: { postcss: true, skylineRenderEnable: false, compileHotReLoad: false },
      scripts: { beforeCompile: "npm run build" },
    }),
  );
  writeFileSync(join(root, ".task-checkin.local.example.json"), '{"envId":"shared-example"}\n');
  return root;
}
function run(root: string) {
  return execFileSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
}
function read(root: string, file: string) {
  return JSON.parse(readFileSync(join(root, file), "utf8"));
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function builtFixture() {
  const root = fixture();
  for (const dir of [
    "miniprogram",
    "src",
    "scripts",
    "cloudfunctions",
    "dist/miniprogram/config",
  ]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  for (const file of [
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "tsconfig.build.json",
  ]) {
    writeFileSync(join(root, file), "{}\n");
  }
  writeFileSync(join(root, "miniprogram/app.wxss"), "page { color: red; }\n");
  writeFileSync(join(root, "dist/miniprogram/app.wxss"), "page { color: red; }\n");
  writeFileSync(join(root, "dist/miniprogram/config/env.js"), "exports.ENV = 'local';\n");
  run(root);
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import { writeBuildFingerprint } from ${JSON.stringify(environmentModule)}; await writeBuildFingerprint(process.cwd());`,
    ],
    { cwd: root },
  );
  return root;
}

function check(root: string) {
  return spawnSync(process.execPath, [checkScript], { cwd: root, encoding: "utf8" });
}

describe("development build freshness check", () => {
  it("prints a reproducible UI fingerprint independent of local cloud environment and line endings", () => {
    const root = builtFixture();
    const first = check(root);
    expect(first.status).toBe(0);
    expect(first.stdout).toMatch(/UI SHA256: [a-f0-9]{64}/);
    writeFileSync(
      join(root, "dist/miniprogram/config/env.js"),
      "exports.ENV = 'another-computer';\n",
    );
    writeFileSync(join(root, "miniprogram/app.wxss"), "page { color: red; }\r\n");
    writeFileSync(join(root, "dist/miniprogram/app.wxss"), "page { color: red; }\r\n");
    const second = check(root);
    expect(second.status).toBe(0);
    expect(second.stdout).toBe(first.stdout);
  });

  it("rejects source changes even when the old output still exists", () => {
    const root = builtFixture();
    writeFileSync(join(root, "miniprogram/app.wxss"), "page { color: blue; }\n");
    const result = check(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("源码或构建配置已经变化");
  });

  it("rejects a tampered output file", () => {
    const root = builtFixture();
    writeFileSync(join(root, "dist/miniprogram/app.wxss"), "page { color: blue; }\n");
    expect(check(root).stderr).toContain("构建文件缺失或已被修改");
    expect(check(root).status).toBe(1);
  });

  it("rejects missing output files", () => {
    const root = builtFixture();
    rmSync(join(root, "dist/miniprogram/app.wxss"));
    const result = check(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("构建文件缺失或已被修改");
  });

  it("rejects private tool overrides before declaring the UI consistent", () => {
    const root = builtFixture();
    const config = read(root, "project.private.config.json");
    config.libVersion = "2.0.0";
    writeFileSync(join(root, "project.private.config.json"), JSON.stringify(config));
    const result = check(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("开发者工具配置与共享配置冲突");
  });
});

describe("cross-computer development setup", () => {
  it("initializes the local environment and aligns tool settings on a fresh checkout", () => {
    const root = fixture();
    run(root);
    expect(read(root, ".task-checkin.local.json")).toEqual({ envId: "shared-example" });
    expect(read(root, "project.private.config.json")).toMatchObject({
      libVersion: "3.17.2",
      setting: { skylineRenderEnable: false, compileHotReLoad: false },
    });
  });

  it("removes conflicting build overrides while retaining personal launch entries and cloud config", () => {
    const root = fixture();
    const local = '{"envId":"my-existing-env","mode":"direct"}\n';
    writeFileSync(join(root, ".task-checkin.local.json"), local);
    writeFileSync(
      join(root, "project.private.config.json"),
      JSON.stringify({
        libVersion: "latest",
        miniprogramRoot: "old/",
        condition: { miniprogram: { list: [{ name: "my-page" }] } },
        scripts: { beforeCompile: "old-command" },
        setting: {
          skylineRenderEnable: true,
          postcss: false,
          compileHotReLoad: true,
          autoAudits: true,
        },
      }),
    );
    run(root);
    const config = read(root, "project.private.config.json");
    expect(config.libVersion).toBe("3.17.2");
    expect(config.miniprogramRoot).toBeUndefined();
    expect(config.scripts).toBeUndefined();
    expect(config.setting).toEqual({
      skylineRenderEnable: false,
      compileHotReLoad: false,
      autoAudits: true,
    });
    expect(config.condition.miniprogram.list).toEqual([{ name: "my-page" }]);
    expect(readFileSync(join(root, ".task-checkin.local.json"), "utf8")).toBe(local);
    const before = readFileSync(join(root, "project.private.config.json"), "utf8");
    run(root);
    expect(readFileSync(join(root, "project.private.config.json"), "utf8")).toBe(before);
  });

  it("fails on invalid private config without overwriting it or initializing other files", () => {
    const root = fixture();
    writeFileSync(join(root, "project.private.config.json"), "{invalid-json");
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("project.private.config.json");
    expect(readFileSync(join(root, "project.private.config.json"), "utf8")).toBe("{invalid-json");
    expect(() => read(root, ".task-checkin.local.json")).toThrow();
  });

  it("rejects invalid local environment JSON before changing developer tool settings", () => {
    const root = fixture();
    writeFileSync(join(root, ".task-checkin.local.json"), "null");
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(".task-checkin.local.json");
    expect(() => read(root, "project.private.config.json")).toThrow();
  });
});
