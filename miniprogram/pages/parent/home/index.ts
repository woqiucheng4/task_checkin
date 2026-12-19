import type { ParentTaskCenterView } from "../../../../src/application/presentation-models.js";
import { buildGrowthSummary } from "../../../presentation/growth-calendar.js";
import { recommendHabitPack } from "../../../presentation/habit-packs.js";
import { buildNavigation, buildTaskRow } from "../../../presentation/page-models.js";
import { navigate, replace } from "../../../services/page-runtime.js";
import {
  command,
  dashboard,
  selectChild,
  selectedFamily,
  showError,
  today,
} from "../../../services/session-runtime.js";

async function load(page: MiniPageInstance) {
  try {
    const view = await dashboard();
    const currentDate = today();
    const pack = recommendHabitPack(view.selectedChild.grade);
    let growth = buildGrowthSummary(view.today.items, currentDate);
    if (typeof command === "function") {
      try {
        const center = await command<ParentTaskCenterView>("GET_PARENT_TASK_CENTER", {
          childId: view.selectedChild.id,
        });
        if (center?.items) growth = buildGrowthSummary(center.items, currentDate);
      } catch {
        // Fallback to today's items if task center summary fails.
      }
    }
    page.setData({
      children: view.children,
      selectedChildId: view.selectedChild.id,
      selectedName: view.selectedChild.nickname,
      tasks: view.today.items.map(buildTaskRow),
      pendingReviews: view.today.pendingReviewCount,
      current: view.currentTree?.progress || 0,
      target: view.currentTree?.threshold || 30,
      treeName: view.currentTree?.name || "还没有种树",
      date: currentDate,
      recommendedPack: pack,
      growth,
      notice: "",
    });
  } catch (error) {
    showError(error);
    page.setData({ notice: error instanceof Error ? error.message : "加载失败" });
  }
}
Page({
  data: {
    children: [],
    navigation: buildNavigation("parent", "home"),
    pendingReviews: 0,
    selectedChildId: "",
    selectedName: "",
    tasks: [],
    current: 0,
    target: 30,
    treeName: "",
    date: today(),
    recommendedPack: recommendHabitPack(1),
    applyingPack: false,
    growth: null,
    notice: "",
  },
  onShow() {
    void load(this);
  },
  async applyRecommendedPack() {
    if (this.data.applyingPack) return;
    const pack = this.data.recommendedPack as ReturnType<typeof recommendHabitPack> | undefined;
    if (!pack || !this.data.selectedChildId) return;
    this.setData({ applyingPack: true });
    try {
      const family = await selectedFamily();
      const currentDate = today();
      for (const task of pack.tasks) {
        await command("PUBLISH_FAMILY_TASK", {
          allowLateSubmission: true,
          category: task.category,
          childIds: [this.data.selectedChildId],
          description: task.description,
          dueAt: new Date(`${currentDate}T23:59:00+08:00`).toISOString(),
          estimatedMinutes: task.estimatedMinutes,
          familyId: family.id,
          importance: task.importance,
          occurrenceDate: currentDate,
          requiresAcademicReview: false,
          schedule: { kind: "DAILY", startDate: currentDate },
          startsAt: new Date(`${currentDate}T00:00:00+08:00`).toISOString(),
          submissionMode: "CONFIRM",
          title: task.title,
        });
      }
      wx.showToast({ icon: "success", title: "习惯套餐已启用" });
      await load(this);
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ applyingPack: false });
    }
  },
  createTask() {
    navigate("/pages/parent/task-editor/index");
  },
  navigateTab(event: { detail: { path?: string } }) {
    if (event.detail.path) replace(event.detail.path);
  },
  openReview() {
    navigate("/pages/parent/reviews/index");
  },
  openRoles() {
    navigate("/pages/shared/role-switcher/index");
  },
  openTask(event: { detail: { assignmentId?: string } }) {
    if (event.detail.assignmentId)
      navigate(`/pages/parent/review-detail/index?id=${event.detail.assignmentId}`);
  },
  async selectChild(event: { currentTarget: { dataset: { id?: string } } }) {
    if (!event.currentTarget.dataset.id) return;
    try {
      await selectChild(event.currentTarget.dataset.id);
      await load(this);
    } catch (error) {
      showError(error);
    }
  },
});
