import { beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, globSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, resolve, relative, isAbsolute } from "node:path";
import vm from "node:vm";

const root = resolve(import.meta.dirname, "../..");
const mini = resolve(root, "dist/miniprogram");
beforeAll(() => {
  const npmCli = process.env.npm_execpath;
  if (!npmCli)
    throw new Error("Run this suite through npm test so the npm CLI can be found on every OS");
  execFileSync(process.execPath, [npmCli, "run", "build"], {
    cwd: root,
    stdio: "pipe",
  });
}, 30000);

function runtime() {
  const definitions: object[] = [];
  const context = vm.createContext({
    Page: (page: object) => definitions.push(page),
    Component: (component: object) => definitions.push(component),
    App: () => {},
    wx: {},
    console,
  });
  const cache = new Map<string, { exports: unknown }>();
  function load(file: string): unknown {
    const path = resolve(file);
    const rel = relative(mini, path);
    if (rel.startsWith("..") || isAbsolute(rel))
      throw new Error(`Mini Program imported outside its package: ${rel}`);
    if (cache.has(path)) return cache.get(path)?.exports;
    const module: { exports: unknown } = { exports: {} };
    cache.set(path, module);
    const run = vm.runInContext(
      `(function(require,module,exports){${readFileSync(path, "utf8")}\n})`,
      context,
    );
    run(
      (id: string) => {
        if (!id.startsWith(".")) throw new Error(`Unexpected external dependency: ${id}`);
        return load(resolve(dirname(path), id));
      },
      module,
      module.exports,
    );
    return module.exports;
  }
  return { load, definitions };
}

function packageBytes(path: string): number {
  const stat = statSync(path);
  if (stat.isFile()) return stat.size;
  return readdirSync(path).reduce((total, entry) => total + packageBytes(resolve(path, entry)), 0);
}

describe("deployable Mini Program package", () => {
  it("refreshes every UI style, template and JSON asset through the default build command", () => {
    const source = resolve(root, "miniprogram");
    const assets = globSync("**/*.{wxss,wxml,json,webp}", { cwd: source });
    expect(assets.length).toBeGreaterThan(60);
    for (const asset of assets) {
      expect(readFileSync(resolve(mini, asset)), asset).toEqual(
        readFileSync(resolve(source, asset)),
      );
    }
  });
  it("loads every registered page from CommonJS without outside-package imports", () => {
    const app = JSON.parse(readFileSync(resolve(mini, "app.json"), "utf8")) as { pages: string[] };
    const sandbox = runtime();
    sandbox.load(resolve(mini, "app.js"));
    for (const page of app.pages) sandbox.load(resolve(mini, `${page}.js`));
    expect(sandbox.definitions).toHaveLength(app.pages.length);
  });
  it("keeps shared theme dependencies inside the shipped package", () => {
    const sandbox = runtime();
    expect(sandbox.load(resolve(mini, "theme/tokens.js"))).toBeDefined();
  });
  it("keeps the real-device preview package within the 2 MiB main-package limit", () => {
    expect(packageBytes(mini)).toBeLessThanOrEqual(2 * 1024 * 1024);
    expect(existsSync(resolve(mini, "miniprogram_npm"))).toBe(false);
    expect(existsSync(resolve(mini, "components/ui-icon/index.wxml"))).toBe(true);
  });
});
