import { buildGrowthSummary } from "../../../presentation/growth-calendar.js";
import { recommendHabitPack } from "../../../presentation/habit-packs.js";
import {
  buildNavigation,
  buildParentTaskRow,
  buildTreeHero,
  treeAsset,
} from "../../../presentation/page-models.js";
import { navigate } from "../../../services/page-runtime.js";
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
  childSelection,
  guardedNavigate,
  invalidateChangedChild,
  openSelection,
  requireCurrentChild,
  taskPath,
} from "../child-context.js";

async function load(page: MiniPageInstance) {
  page.setData({
    loading: true,
    selectionRequired: true,
    selectedChildId: "",
    tasks: [],
    pendingReviews: 0,
    current: 0,
  });
  try {
    const view = await dashboard("home");
    const currentDate = today();
    const selection = childSelection(view);
    const tree = view.currentTree;
    const hero = tree && buildTreeHero(tree);
    const pack = recommendHabitPack(view.selectedChild?.grade);
    const growth = buildGrowthSummary(view.today.items, currentDate);
    page.setData({
      ...selection,
      tasks: view.today.items.map(buildParentTaskRow),
      pendingReviews: view.today.pendingReviewCount,
      current: view.currentTree?.progress || 0,
      target: view.currentTree?.threshold || 30,
      treeStage: hero?.stageLabel || "还未种树",
      treeImage: tree ? treeAsset(tree.status, tree.stage, undefined, tree.fruitName) : "",
      progressPercent: hero?.progressPercent || 0,
      treeName: view.currentTree?.name || "还没有种树",
      date: currentDate,
      recommendedPack: pack,
      growth,
      notice: "",
    });
  } catch (error) {
    showError(error);
    page.setData({ notice: error instanceof Error ? error.message : "加载失败" });
  } finally {
    page.setData({ loading: false });
  }
}
Page({
  data: {
    guest: false,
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
    loading: true,
    selectionRequired: true,
    selectionMessage: "请选择要操作的孩子",
    selectionAction: "选择孩子",
  },
  onLoad(query: { legacy?: string; guest?: string }) {
    if (query.guest === "1") this.setData({ guest: true, loading: false });
    if (query.legacy) wx.showToast({ icon: "none", title: "请由家长选择孩子后继续操作" });
  },
  async onShow() {
    if (this.data.guest) return;
    await load(this);
  },
  async applyRecommendedPack() {
    if (this.data.applyingPack || this.data.selectionRequired || !this.data.selectedChildId) return;
    const pack = this.data.recommendedPack as ReturnType<typeof recommendHabitPack> | undefined;
    if (!pack) return;
    const childId = String(this.data.selectedChildId);
    this.setData({ applyingPack: true });
    try {
      await requireCurrentChild(childId);
      const shell = typeof accountShell === "function" ? await accountShell() : undefined;
      const targetFamily =
        shell?.families.find((f) => f.children.some((c) => c.id === childId)) ||
        (await selectedFamily());
      const currentDate = today();
      for (const task of pack.tasks) {
        await requireCurrentChild(childId);
        await command("PUBLISH_FAMILY_TASK", {
          allowLateSubmission: true,
          category: task.category,
          childIds: [childId],
          description: task.description,
          dueAt: new Date(`${currentDate}T23:59:00+08:00`).toISOString(),
          estimatedMinutes: task.estimatedMinutes,
          familyId: targetFamily.id,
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
      await invalidateChangedChild(this);
    } finally {
      this.setData({ applyingPack: false });
    }
  },
  createTask() {
    if (this.data.guest) {
      navigate("/pages/bootstrap/index?role=parent&intent=create-task");
      return;
    }
    guardedNavigate(this, "/pages/parent/task-editor/index");
  },
  openSelection() {
    openSelection(this);
  },
  openOrchard() {
    guardedNavigate(this, "/pages/parent/orchard/index");
  },
  openGroups() {
    guardedNavigate(this, "/pages/parent/groups/index");
  },
  navigateTab(event: { detail: { path?: string } }) {
    if (event.detail.path) guardedNavigate(this, event.detail.path, true);
  },
  openReview() {
    guardedNavigate(this, "/pages/parent/reviews/index");
  },
  openRoles() {
    navigate("/pages/shared/role-switcher/index");
  },
  openTask(event: { detail: { assignmentId?: string } }) {
    if (event.detail.assignmentId) guardedNavigate(this, taskPath(this, event.detail.assignmentId));
  },
  async selectChild(event: { currentTarget: { dataset: { id?: string } } }) {
    if (!event.currentTarget.dataset.id) return;
    if (this.data.loading) return;
    this.setData({ loading: true });
    try {
      await selectChild(event.currentTarget.dataset.id);
      await load(this);
    } catch (error) {
      showError(error);
      this.setData({ loading: false });
    }
  },
});
