import type {
  ParentTaskCenterView,
  PresentationTaskItemView,
} from "../../../../src/application/presentation-models.js";
import {
  command,
  selectedChild,
  selectedFamily,
  showError,
  today,
} from "../../../services/session-runtime.js";
import { buildNavigation, buildTaskRow } from "../../../presentation/page-models.js";
import { navigate, replace } from "../../../services/page-runtime.js";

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

async function loadTasks(page: MiniPageInstance): Promise<void> {
  page.setData({ loading: true, error: "" });
  try {
    const currentDate = today();
    const result = await command<ParentTaskCenterView>("GET_PARENT_TASK_CENTER", {
      childId: await selectedChild(),
    });
    const reusable = findYesterdayFamilyTasks(result.items, currentDate);
    page.setData({
      allTasks: result.items,
      child: result.child.nickname,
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
    navigation: buildNavigation("parent", "tasks"),
    tasks: [],
    allTasks: [],
    yesterdayCount: 0,
    reusing: false,
    child: "",
    date: today(),
    loading: true,
    error: "",
  },
  async onShow() {
    await loadTasks(this);
  },
  chooseFilter(event: {
    readonly currentTarget: { readonly dataset: { readonly filter?: string } };
  }) {
    const filter = event.currentTarget.dataset.filter;
    if (filter !== undefined) display(this, filter);
  },
  async reuseYesterday() {
    if (this.data.reusing) return;
    const currentDate = today();
    const candidates = findYesterdayFamilyTasks(
      (this.data.allTasks as PresentationTaskItemView[]) || [],
      currentDate,
    );
    if (!candidates.length) {
      wx.showToast({ icon: "none", title: "昨日没有可复制的家庭任务" });
      return;
    }
    this.setData({ reusing: true });
    try {
      const family = await selectedFamily();
      const childId = await selectedChild();
      let created = 0;
      for (const task of candidates) {
        await command("PUBLISH_FAMILY_TASK", {
          allowLateSubmission: true,
          category: task.category,
          childIds: [childId],
          ...(task.description ? { description: task.description } : {}),
          dueAt: new Date(`${currentDate}T23:59:00+08:00`).toISOString(),
          estimatedMinutes: 15,
          familyId: family.id,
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
      await loadTasks(this);
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ reusing: false });
    }
  },
  createTask() {
    navigate("/pages/parent/task-editor/index");
  },
  navigateTab(event: { readonly detail: { readonly path?: string } }) {
    const path = event.detail.path;
    if (path !== undefined) replace(path);
  },
  openTask(event: { readonly detail: { readonly assignmentId?: string } }) {
    const id = event.detail.assignmentId;
    if (id !== undefined) navigate(`/pages/parent/review-detail/index?id=${id}`);
  },
});

function display(page: MiniPageInstance, filter: string): void {
  const all = page.data.allTasks as PresentationTaskItemView[];
  page.setData({
    filter,
    tasks: all
      .filter((task) => filter === "ALL" || task.source === filter)
      .map((task) => ({ ...buildTaskRow(task), focus: task.importance === "REQUIRED" })),
  });
}
