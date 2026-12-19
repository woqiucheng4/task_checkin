import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PresentationTaskItemView } from "../../src/application/presentation-models.js";
import { buildGrowthSummary } from "../../miniprogram/presentation/growth-calendar.js";
import { recommendHabitPack } from "../../miniprogram/presentation/habit-packs.js";

const session = vi.hoisted(() => ({
  accountShell: vi.fn(),
  childClient: { execute: vi.fn() },
  command: vi.fn(),
  dashboard: vi.fn(),
  selectedChild: vi.fn(),
  selectedFamily: vi.fn(),
  selectChild: vi.fn(),
  showError: vi.fn(),
  taskDetail: vi.fn(),
  today: () => "2026-09-07",
}));

const pageRuntime = vi.hoisted(() => ({
  navigate: vi.fn(),
  replace: vi.fn(),
  coreApiClient: { execute: vi.fn() },
}));

vi.mock("../../miniprogram/services/session-runtime.js", () => session);
vi.mock("../../miniprogram/services/page-runtime.js", () => pageRuntime);

beforeEach(() => {
  vi.clearAllMocks();
  session.selectedChild.mockResolvedValue("child-real");
  session.selectedFamily.mockResolvedValue({
    id: "family-real",
    name: "真实家庭",
    children: [{ id: "child-real", nickname: "小新", grade: 3 }],
  });
  session.accountShell.mockResolvedValue({
    families: [
      { id: "family-real", name: "真实家庭", children: [{ id: "child-real", nickname: "小新" }] },
    ],
    organizations: [],
    groups: [],
  });
  pageRuntime.coreApiClient.execute.mockResolvedValue({ ok: true, data: { id: "task-pack" } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

function makeItem(
  date: string,
  overrides: Partial<PresentationTaskItemView> = {},
): PresentationTaskItemView {
  return {
    assignmentId: `a-${date}-${Math.random()}`,
    title: "每日任务",
    source: "FAMILY",
    category: "LIFE",
    importance: "REQUIRED",
    submissionMode: "CONFIRM",
    startsAt: `${date}T00:00:00+08:00`,
    dueAt: `${date}T23:59:00+08:00`,
    taskState: "SUBMITTED",
    academicState: "NOT_REQUIRED",
    rewardState: "GRANTED",
    ...overrides,
  };
}

async function loadPage<T extends Record<string, unknown>>(path: string) {
  let definition: (T & { data: Record<string, unknown> }) | undefined;
  vi.stubGlobal("Page", (value: T & { data: Record<string, unknown> }) => {
    definition = value;
  });
  const wxMock = {
    showToast: vi.fn(),
    navigateBack: vi.fn(),
    redirectTo: vi.fn(),
    getStorageSync: () => undefined,
    setStorageSync: vi.fn(),
  };
  vi.stubGlobal("wx", wxMock);
  await import(path);
  if (!definition) throw new Error(`Page not registered for ${path}`);
  const page = {
    ...definition,
    data: { ...definition.data },
    setData(value: object) {
      Object.assign(this.data, value);
    },
  };
  return { page, wxMock };
}

it("computes forgiving growth streak without breaking on excused or no-task days", () => {
  const summary = buildGrowthSummary(
    [
      makeItem("2026-09-07", { taskState: "SUBMITTED", rewardState: "GRANTED" }),
      makeItem("2026-09-06", { taskState: "EXCUSED", rewardState: "NOT_ELIGIBLE" }),
      // 2026-09-05 has no tasks (should not break streak)
      makeItem("2026-09-04", { taskState: "SUBMITTED", rewardState: "GRANTED" }),
    ],
    "2026-09-07",
  );
  expect(summary.streakDays).toBe(2);
  expect(summary.streakText).toBe("已持续成长 2 天");
  expect(summary.weeklyCompletedTasks).toBe(2);
  expect(summary.weeklyExcusedTasks).toBe(1);
  expect(summary.days).toHaveLength(30);
  expect(summary.days[5]?.status).toBe("excused");
  expect(summary.days[6]?.status).toBe("completed");

  const fresh = buildGrowthSummary([], "2026-09-07");
  expect(fresh.streakText).toBe("重新出发，第 1 天");
});

it("recommends grade-appropriate habit packs and applies a daily pack in parent task editor", async () => {
  expect(recommendHabitPack(1).id).toBe("grade-1-2");
  expect(recommendHabitPack(4).id).toBe("grade-3-4");
  expect(recommendHabitPack(6).id).toBe("grade-5-6");

  const { page, wxMock } = await loadPage<{
    applyHabitPack(
      this: MiniPageInstance,
      event: { currentTarget: { dataset: { id?: string } } },
    ): Promise<void>;
  }>("../../miniprogram/pages/parent/task-editor/index.js");

  await page.applyHabitPack({ currentTarget: { dataset: { id: "grade-3-4" } } });
  expect(pageRuntime.coreApiClient.execute).toHaveBeenCalledTimes(3);
  expect(pageRuntime.coreApiClient.execute).toHaveBeenCalledWith(
    "PUBLISH_FAMILY_TASK",
    expect.objectContaining({
      schedule: { kind: "DAILY", startDate: "2026-09-07" },
      submissionMode: "CONFIRM",
    }),
  );
  expect(wxMock.navigateBack).toHaveBeenCalled();
});

it("reuses yesterday family tasks without duplicating tasks already scheduled today", async () => {
  const yesterdayTask = makeItem("2026-09-06", { title: "练字 15 分钟", category: "LANGUAGE" });
  const duplicateTask = makeItem("2026-09-06", { title: "整理书包" });
  const todayTask = makeItem("2026-09-07", { title: "整理书包" });
  session.command.mockImplementation(async (action: string) => {
    if (action === "GET_PARENT_TASK_CENTER") {
      return {
        child: { id: "child-real", nickname: "小新" },
        items: [yesterdayTask, duplicateTask, todayTask],
      };
    }
    return { id: "published-copy" };
  });

  const { page } = await loadPage<{
    onShow(this: MiniPageInstance): Promise<void>;
    reuseYesterday(this: MiniPageInstance): Promise<void>;
  }>("../../miniprogram/pages/parent/tasks/index.js");

  await page.onShow();
  expect(page.data.yesterdayCount).toBe(1);

  await page.reuseYesterday();
  expect(session.command).toHaveBeenCalledWith(
    "PUBLISH_FAMILY_TASK",
    expect.objectContaining({
      title: "练字 15 分钟",
      occurrenceDate: "2026-09-07",
    }),
  );
});

it("batch-approves only pure CONFIRM family tasks without media attachments", async () => {
  session.command.mockImplementation(async (action: string) => {
    if (action === "GET_REVIEW_QUEUE") {
      return {
        kind: "FAMILY",
        childId: "child-real",
        items: [
          {
            assignmentId: "a-confirm",
            childId: "child-real",
            childLabel: "小新",
            title: "整理书包",
            source: "FAMILY",
            submissionMode: "CONFIRM",
            mediaCount: 0,
            academicState: "NOT_REQUIRED",
            rewardState: "PROTECTED",
          },
          {
            assignmentId: "a-photo",
            childId: "child-real",
            childLabel: "小新",
            title: "口算拍照",
            source: "FAMILY",
            submissionMode: "PHOTO",
            mediaCount: 1,
            academicState: "NOT_REQUIRED",
            rewardState: "PROTECTED",
          },
        ],
      };
    }
    return { ok: true };
  });

  const { page } = await loadPage<{
    onShow(this: MiniPageInstance): Promise<void>;
    approveBatch(this: MiniPageInstance): Promise<void>;
  }>("../../miniprogram/pages/parent/reviews/index.js");

  await page.onShow();
  await vi.waitFor(() => expect(page.data.batchEligibleIds).toEqual(["a-confirm"]));

  await page.approveBatch();
  expect(session.command).toHaveBeenCalledWith("FAMILY_REVIEW", {
    assignmentId: "a-confirm",
    decision: "APPROVE",
    note: "一键确认完成",
  });
  expect(session.command).not.toHaveBeenCalledWith(
    "FAMILY_REVIEW",
    expect.objectContaining({ assignmentId: "a-photo" }),
  );
});

it("shows the sunlight protection micro-ritual after child submission succeeds", async () => {
  session.childClient.execute.mockResolvedValue({ ok: true, data: { id: "sub-1" } });

  const { page, wxMock } = await loadPage<{
    submit(this: MiniPageInstance): Promise<void>;
    finishCelebration(this: MiniPageInstance): void;
  }>("../../miniprogram/pages/child/submit/index.js");

  page.setData({ assignmentId: "a-1", mode: "CONFIRM" });
  await page.submit();
  expect(page.data.celebrating).toBe(true);

  page.finishCelebration();
  expect(page.data.celebrating).toBe(false);
  expect(wxMock.redirectTo).toHaveBeenCalledWith({
    url: "/pages/child/task/index?id=a-1&state=submitted",
  });
});
