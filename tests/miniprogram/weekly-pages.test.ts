import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const state = vi.hoisted(() => ({ childId: "a" }));
const cloud = vi.hoisted(() => ({ execute: vi.fn() }));
const initialization = vi.hoisted(() => ({
  dashboard: vi.fn(),
  selectedChild: vi.fn(),
  showError: vi.fn(),
}));
const navigation = vi.hoisted(() => ({
  navigate: vi.fn(),
  replace: vi.fn(),
  coreApiClient: cloud,
}));
vi.mock("../../miniprogram/services/page-runtime.js", () => navigation);
vi.mock("../../miniprogram/services/session-runtime.js", () => ({
  selectedChild: initialization.selectedChild,
  selectChild: async (id: string) => {
    state.childId = id;
  },
  showError: initialization.showError,
  today: () => "2026-09-21",
  dashboard: initialization.dashboard,
}));
const dashboardView = (childId = state.childId) => ({
  selectedChild: { id: childId, nickname: childId },
  children: [
    { id: "a", nickname: "甲" },
    { id: "b", nickname: "乙" },
  ],
  selectionRequired: false,
  today: { items: [], pendingReviewCount: 2 },
  currentTree: {
    progress: 18,
    threshold: 200,
    stage: "幼苗",
    status: "GROWING",
    catalogId: "apple",
  },
});
type NativePage = MiniPageInstance & {
  onShow(): Promise<void>;
  onHide(): void;
  onLoad(query: Record<string, string>): Promise<void>;
  retryWeekly(): Promise<void>;
  retry(): Promise<void>;
  loadMore(): Promise<void>;
  openWeekly(): void;
  openReport(event: { currentTarget: { dataset: { week: string } } }): void;
  selectChild(event: { currentTarget: { dataset: { id: string } } }): Promise<void>;
};
async function page(name: string) {
  let definition: NativePage | undefined;
  vi.stubGlobal("Page", (value: NativePage) => {
    definition = value;
  });
  await import(`../../miniprogram/pages/parent/${name}/index.ts`);
  if (!definition) throw new Error("missing native page");
  return {
    ...definition,
    data: structuredClone(definition.data),
    setData(value: object) {
      Object.assign(this.data, value);
    },
  };
}
const report = (childId = "a") => ({
  id: `${childId}:2026-09-14`,
  childId,
  weekStart: "2026-09-14",
  weekEnd: "2026-09-20",
  revision: 1,
  sunlight: 4,
  totals: { total: 6, completed: 4, notCompleted: 1, pending: 1, cancelled: 0 },
  bySource: {
    family: { total: 4, completed: 3, notCompleted: 1, pending: 0, cancelled: 0 },
    teacher: { total: 2, completed: 1, notCompleted: 0, pending: 1, cancelled: 0 },
  },
  treeStart: { available: false },
  treeEnd: { available: true, currentTree: null, pendingSunlight: 3 },
  harvests: [],
  tip: "一起回顾",
  methodology: "按计划日期，阳光按发放时间",
});
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  state.childId = "a";
  initialization.dashboard.mockReset().mockImplementation(async () => dashboardView());
  initialization.selectedChild.mockReset().mockImplementation(async () => state.childId);
  vi.stubGlobal("wx", {
    getStorageSync: vi.fn(),
    setStorageSync: vi.fn(),
    removeStorageSync: vi.fn(),
    navigateBack: vi.fn(),
  });
  cloud.execute.mockImplementation(async (action: string, payload: { childId: string }) => ({
    ok: true,
    data:
      action === "GET_WEEKLY_REPORT"
        ? report(payload.childId)
        : { reports: [report(payload.childId)], hasMore: false },
  }));
});
afterEach(() => vi.unstubAllGlobals());
it("weekly report requests belong to the history page, not the today page", async () => {
  const home = await page("home");
  await home.onShow();
  expect(home.data.pendingReviews).toBe(2);
  expect(home.data.notice).toBe("");
  expect(home.data.loading).toBe(false);
  expect(cloud.execute).not.toHaveBeenCalledWith(
    "GET_WEEKLY_REPORT",
    expect.anything(),
    expect.anything(),
  );
  expect(cloud.execute).not.toHaveBeenCalledWith(
    "GET_WEEKLY_REPORTS",
    expect.anything(),
    expect.anything(),
  );
  expect(readFileSync("miniprogram/pages/parent/home/index.wxml", "utf8")).not.toContain(
    "每周成长回顾",
  );
  expect(readFileSync("miniprogram/pages/parent/profile/index.wxml", "utf8")).toContain("成长周报");
});
it("registers history/detail routes, handles empty history, and clears detail on scope switch", async () => {
  const config = JSON.parse(readFileSync("miniprogram/app.json", "utf8"));
  expect(config.pages).toContain("pages/parent/weekly-reports/index");
  expect(config.pages).toContain("pages/parent/weekly-detail/index");
  const history = await page("weekly-reports");
  await history.onLoad({ childId: "a" });
  await history.onShow();
  expect(history.data.reports).toHaveLength(1);
  history.openReport({ currentTarget: { dataset: { week: "2026-09-14" } } });
  expect(navigation.navigate).toHaveBeenCalledWith(
    "/pages/parent/weekly-detail/index?childId=a&weekStart=2026-09-14",
  );
  const detail = await page("weekly-detail");
  await detail.onLoad({ childId: "a", weekStart: "2026-09-14" });
  await detail.onShow();
  expect(detail.data.report).toMatchObject({ sunlight: 4 });
  expect(detail.data.treeStartLabel).toBe("历史阶段暂无记录");
  expect(detail.data.treeEndLabel).toContain("暂无当前果树");
  state.childId = "b";
  await detail.onShow();
  expect(detail.data.report).toBe(null);
  expect(detail.data.error).toContain("孩子已切换");
  cloud.execute.mockResolvedValue({ ok: true, data: { reports: [], hasMore: false } });
  state.childId = "a";
  await history.onShow();
  expect(history.data.empty).toBe(true);
});
it("history opened without a route child resolves current scope before loading", async () => {
  const history = await page("weekly-reports");
  const initializing = history.onLoad({});
  const showing = history.onShow();
  await Promise.all([initializing, showing]);
  expect(history.data.loading).toBe(false);
  expect(history.data.reports).toHaveLength(1);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

it.each(["weekly-reports"])(
  "%s cannot restart hidden report loading after initialization resolves",
  async (name) => {
    const pending = deferred<ReturnType<typeof dashboardView> | string>();
    initialization.selectedChild.mockImplementationOnce(() => pending.promise);
    const subject = await page(name);
    await subject.onLoad({});
    const showing = subject.onShow();
    subject.onHide();
    const hidden = structuredClone(subject.data);
    pending.resolve("a");
    await showing;
    expect(cloud.execute).not.toHaveBeenCalled();
    expect(subject.data).toEqual(hidden);
  },
);

it.each([
  ["weekly-reports", false, false],
  ["weekly-reports", true, false],
  ["weekly-reports", false, true],
  ["weekly-reports", true, true],
] as const)(
  "%s older initialization (failure=%s, first=%s) cannot overwrite a newer show",
  async (name, failure, olderFirst) => {
    const old = deferred<ReturnType<typeof dashboardView> | string>();
    const fresh = deferred<ReturnType<typeof dashboardView> | string>();
    const source = initialization.selectedChild;
    source.mockImplementationOnce(() => old.promise).mockImplementationOnce(() => fresh.promise);
    const subject = await page(name);
    await subject.onLoad({});
    const previous = subject.onShow();
    subject.onHide();
    state.childId = "b";
    const current = subject.onShow();
    const settleOld = async () => {
      const before = structuredClone(subject.data);
      if (failure) old.reject(new Error("旧初始化失败"));
      else old.resolve("a");
      await previous;
      expect(subject.data).toEqual(before);
      expect(initialization.showError).not.toHaveBeenCalled();
    };
    if (olderFirst) {
      await settleOld();
      expect(cloud.execute).not.toHaveBeenCalled();
    }
    fresh.resolve("b");
    await current;
    if (!olderFirst) await settleOld();
    expect(subject.data.selectedChildId).toBe("b");
    expect(subject.data.loading).toBe(false);
    expect((subject.data.reports as unknown[])[0]).toMatchObject({ childId: "b" });
    expect(cloud.execute).toHaveBeenCalledTimes(1);
  },
);

it.each([
  ["weekly-reports", 1],
  ["weekly-reports", 2],
  ["weekly-detail", 1],
  ["weekly-detail", 2],
] as const)("%s does not dispatch after hiding during child preflight %s", async (name, call) => {
  const pending = deferred<string>();
  if (call === 2) initialization.selectedChild.mockResolvedValueOnce("a");
  initialization.selectedChild.mockImplementationOnce(() => pending.promise);
  const subject = await page(name);
  await subject.onLoad({ childId: "a", weekStart: "2026-09-14" });
  const showing = subject.onShow();
  await vi.waitFor(() => expect(initialization.selectedChild).toHaveBeenCalledTimes(call));
  subject.onHide();
  const hidden = structuredClone(subject.data);
  pending.resolve("a");
  await showing;
  expect(cloud.execute).not.toHaveBeenCalled();
  expect(subject.data).toEqual(hidden);
});

it("history retries default child initialization and keeps pagination usable", async () => {
  initialization.selectedChild.mockRejectedValueOnce(new Error("选中孩子加载失败"));
  const history = await page("weekly-reports");
  await history.onLoad({});
  await history.onShow();
  expect(history.data.error).toBe("选中孩子加载失败");
  cloud.execute.mockResolvedValueOnce({
    ok: true,
    data: { reports: [report()], hasMore: true, nextBefore: "2026-09-14" },
  });
  await history.retry();
  expect(history.data.error).toBe("");
  expect(history.data.reports).toHaveLength(1);
  cloud.execute.mockResolvedValueOnce({
    ok: true,
    data: {
      reports: [{ ...report(), id: "a:2026-09-07", weekStart: "2026-09-07" }],
      hasMore: false,
    },
  });
  await history.loadMore();
  expect(history.data.reports).toHaveLength(2);
  expect(history.data.hasMore).toBe(false);
  expect(cloud.execute).toHaveBeenLastCalledWith(
    "GET_WEEKLY_REPORTS",
    { childId: "a", beforeWeek: "2026-09-14" },
    { mode: "ACCOUNT" },
  );
});

it.each([false, true])(
  "detail older preflight (failure=%s) cannot affect the new show or its retry",
  async (failure) => {
    const pending = deferred<string>();
    initialization.selectedChild.mockImplementationOnce(() => pending.promise);
    const detail = await page("weekly-detail");
    await detail.onLoad({ childId: "a", weekStart: "2026-09-14" });
    const previous = detail.onShow();
    detail.onHide();
    await detail.onShow();
    const current = structuredClone(detail.data);
    if (failure) pending.reject(new Error("旧检查失败"));
    else pending.resolve("a");
    await previous;
    expect(detail.data).toEqual(current);
    expect(cloud.execute).toHaveBeenCalledTimes(1);
    cloud.execute.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "详情暂不可用" },
    });
    await detail.retry();
    expect(detail.data.error).toBe("详情暂不可用");
    await detail.retry();
    expect(detail.data.error).toBe("");
    expect(detail.data.report).toMatchObject({ childId: "a" });
  },
);
