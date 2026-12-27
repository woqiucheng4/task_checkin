import { afterEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  command: vi.fn(),
  navigate: vi.fn(),
  selectTeacherGroup: vi.fn(),
}));
vi.mock("../../miniprogram/services/teacher-runtime.js", () => ({
  teacherGroups: async () => [
    { id: "a", name: "甲组" },
    { id: "b", name: "乙组" },
  ],
  selectedTeacherGroup: async () => ({ id: "a", name: "甲组" }),
  selectTeacherGroup: mocks.selectTeacherGroup,
}));
vi.mock("../../miniprogram/services/session-runtime.js", () => ({ command: mocks.command }));
vi.mock("../../miniprogram/services/page-runtime.js", () => ({ navigate: mocks.navigate }));

interface WeeklyPage extends MiniPageInstance {
  onShow(): Promise<void>;
  onHide(): void;
  chooseGroup(event: { currentTarget: { dataset: { id: string } } }): Promise<void>;
  openReport(event: { currentTarget: { dataset: { child: string; week: string } } }): void;
}

afterEach(() => vi.unstubAllGlobals());
it("browses another group's reports without changing the next publication target", async () => {
  let page: WeeklyPage | undefined;
  vi.stubGlobal("Page", (definition: WeeklyPage) => {
    page = {
      ...definition,
      setData(values: object) {
        Object.assign(this.data, values);
      },
    };
  });
  mocks.command.mockResolvedValue({ reports: [], hasMore: false });
  await import("../../miniprogram/pages/teacher/weekly-reports/index.js");
  if (!page) throw new Error("missing weekly page");
  await page.onShow();
  expect(mocks.command).toHaveBeenLastCalledWith("GET_TEACHER_WEEKLY_REPORTS", { groupId: "a" });
  await page.chooseGroup({ currentTarget: { dataset: { id: "b" } } });
  page.openReport({ currentTarget: { dataset: { child: "child", week: "2026-09-14" } } });
  expect(mocks.navigate).toHaveBeenCalledWith(
    "/pages/teacher/weekly-detail/index?groupId=b&childId=child&weekStart=2026-09-14",
  );
  page.onHide();
  await page.onShow();
  expect(mocks.command).toHaveBeenLastCalledWith("GET_TEACHER_WEEKLY_REPORTS", { groupId: "b" });
  expect(mocks.selectTeacherGroup).not.toHaveBeenCalled();
});
