import { loadParentTabData } from "../../../services/parent-tab-data-cache.js";
import type {
  ParentTaskCenterView,
  PresentationTaskItemView,
} from "../../../../src/application/presentation-models.js";
import { buildNavigation, buildParentTaskRow } from "../../../presentation/page-models.js";
import {
  accountShell,
  command,
  dashboard,
  selectChild,
  selectedFamily,
  showError,
  today,
} from "../../../services/session-runtime.js";
import {
  childCommand,
  childSelection,
  guardedNavigate,
  invalidateChangedChild,
  openSelection,
  requireCurrentChild,
  taskPath,
} from "../child-context.js";

function dateOf(item: PresentationTaskItemView): string {
  const raw = item.startsAt || item.dueAt || "";
  const ts = Date.parse(raw);
  if (!Number.isNaN(ts)) return new Date(ts + 8 * 3600000).toISOString().slice(0, 10);
  return raw.slice(0, 10);
}

function yesterdayOf(todayDate: string): string {
  return new Date(Date.parse(`${todayDate}T00:00:00.000Z`) - 86400000).toISOString().slice(0, 10);
}

function findYesterdayFamilyTasks(
  items: readonly PresentationTaskItemView[],
  todayDate: string,
): PresentationTaskItemView[] {
  const yesterday = yesterdayOf(todayDate);
  const todayTitles = new Set(
    items.filter((item) => dateOf(item) === todayDate).map((item) => item.title.trim()),
  );
  const seen = new Set<string>();
  return items.filter((item) => {
    if (item.source !== "FAMILY" || dateOf(item) !== yesterday) return false;
    const key = item.title.trim();
    if (!key || todayTitles.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function load(page: MiniPageInstance) {
  page.setData({
    loading: true,
    error: "",
    tasks: [],
    allTasks: [],
    yesterdayCount: 0,
    selectedChildId: "",
    selectionRequired: true,
  });
  try {
    const view = await dashboard("tasks");
    page.setData(childSelection(view));
    if (view.selectionRequired) return;
    const currentDate = today();
    const result = await loadParentTabData(view.selectedChild.id, "tasks", () =>
      childCommand<ParentTaskCenterView>(view.selectedChild.id, "GET_PARENT_TASK_CENTER"),
    );
    await requireCurrentChild(view.selectedChild.id);
    const reusable = findYesterdayFamilyTasks(result.items, currentDate);
    page.setData({
      allTasks: result.items,
      date: currentDate,
      yesterdayCount: reusable.length,
    });
    display(page, String(page.data.filter));
  } catch (error) {
    page.setData({ error: error instanceof Error ? error.message : "加载失败" });
    showError(error);
  } finally {
    page.setData({ loading: false });
  }
}

Page({
  data: {
    filter: "ALL",
    phase: "ALL",
    phases: [
      { key: "ALL", label: "全部状态" },
      { key: "PENDING", label: "进行中" },
      { key: "SUBMITTED", label: "待审核" },
      { key: "COMPLETED", label: "已完成" },
    ],
    navigation: buildNavigation("parent", "tasks"),
    tasks: [],
    allTasks: [],
    yesterdayCount: 0,
    reusing: false,
    children: [],
    selectedChildId: "",
    selectedName: "",
    selectionRequired: true,
    selectionMessage: "请选择要操作的孩子",
    selectionAction: "选择孩子",
    date: today(),
    loading: true,
    error: "",
  },
  async onShow() {
    await load(this);
  },
  async reuseYesterday() {
    if (this.data.reusing || this.data.selectionRequired || !this.data.selectedChildId) return;
    const currentDate = today();
    const candidates = findYesterdayFamilyTasks(
      (this.data.allTasks as PresentationTaskItemView[]) || [],
      currentDate,
    );
    if (!candidates.length) {
      wx.showToast({ icon: "none", title: "昨日没有可复制的家庭任务" });
      return;
    }
    const childId = String(this.data.selectedChildId);
    this.setData({ reusing: true });
    try {
      await requireCurrentChild(childId);
      const shell = typeof accountShell === "function" ? await accountShell() : undefined;
      const targetFamily =
        shell?.families.find((f) => f.children.some((c) => c.id === childId)) ||
        (await selectedFamily());
      let created = 0;
      for (const task of candidates) {
        await requireCurrentChild(childId);
        await command("PUBLISH_FAMILY_TASK", {
          allowLateSubmission: true,
          category: task.category,
          childIds: [childId],
          ...(task.description ? { description: task.description } : {}),
          dueAt: new Date(`${currentDate}T23:59:00+08:00`).toISOString(),
          estimatedMinutes: 15,
          familyId: targetFamily.id,
          importance: task.importance,
          occurrenceDate: currentDate,
          requiresAcademicReview: false,
          schedule: { kind: "ONCE", date: currentDate },
          startsAt: new Date(`${currentDate}T00:00:00+08:00`).toISOString(),
          submissionMode: task.submissionMode,
          title: task.title,
        });
        created += 1;
      }
      wx.showToast({ icon: "success", title: `已复制 ${created} 项到今天` });
      await load(this);
    } catch (error) {
      showError(error);
      await invalidateChangedChild(this);
    } finally {
      this.setData({ reusing: false });
    }
  },
  async selectChild(event: { currentTarget: { dataset: { id?: string } } }) {
    if (this.data.loading || !event.currentTarget.dataset.id) return;
    this.setData({ loading: true });
    try {
      await selectChild(event.currentTarget.dataset.id);
      await load(this);
    } catch (error) {
      showError(error);
      this.setData({ loading: false });
    }
  },
  choosePhase(event: { currentTarget: { dataset: { phase: string } } }) {
    this.setData({ phase: event.currentTarget.dataset.phase });
    display(this, String(this.data.filter));
  },
  chooseFilter(event: { currentTarget: { dataset: { filter?: string } } }) {
    if (event.currentTarget.dataset.filter) display(this, event.currentTarget.dataset.filter);
  },
  openSelection() {
    openSelection(this);
  },
  createTask() {
    guardedNavigate(this, "/pages/parent/task-editor/index");
  },
  navigateTab(event: { detail: { path?: string } }) {
    if (event.detail.path) guardedNavigate(this, event.detail.path, true);
  },
  openTask(event: { detail: { assignmentId?: string } }) {
    if (event.detail.assignmentId) guardedNavigate(this, taskPath(this, event.detail.assignmentId));
  },
});

function display(page: MiniPageInstance, filter: string): void {
  const all = page.data.allTasks as PresentationTaskItemView[];
  page.setData({
    filter,
    tasks: all
      .filter((task) => filter === "ALL" || task.source === filter)
      .filter((task) => {
        const phase = page.data.phase;
        if (!phase || phase === "ALL") return true;
        if (phase === "PENDING") return ["PENDING", "REVISION_REQUIRED"].includes(task.taskState);
        return task.taskState === phase;
      })
      .map((task) => ({
        ...buildParentTaskRow(task),
        focus: task.importance === "REQUIRED",
      })),
  });
}
