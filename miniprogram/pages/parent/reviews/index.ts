import { clearParentPin, pinGeneration } from "../../../services/parent-pin-session.js";
import { isPinError } from "../../../services/command-error.js";
import type { ReviewQueueView } from "../../../../src/application/presentation-models.js";
import { dashboard, selectChild, showError } from "../../../services/session-runtime.js";
import {
  childCommand,
  childSelection,
  guardedNavigate,
  openSelection,
  requireCurrentChild,
} from "../child-context.js";

const ACADEMIC_LABELS: Record<string, string> = {
  NOT_REQUIRED: "家庭任务",
  PENDING: "等待老师审核",
  APPROVED: "老师已通过",
  REVISION_REQUIRED: "老师要求订正",
  EXCUSED: "已免除",
};

async function load(page: MiniPageInstance) {
  const generation = pinGeneration();
  page.setData({
    pinRequired: false,
    loading: true,
    error: "",
    items: [],
    batchEligibleIds: [],
    selectedChildId: "",
    selectionRequired: true,
  });
  try {
    const home = await dashboard();
    page.setData(childSelection(home));
    if (home.selectionRequired) return;
    const queue = await childCommand<ReviewQueueView>(home.selectedChild.id, "GET_REVIEW_QUEUE", {
      kind: "FAMILY",
    });
    await requireCurrentChild(home.selectedChild.id);
    if (generation !== pinGeneration()) return;
    const rows = queue.items.map((item) => {
      const isFamily = "source" in item && item.source === "FAMILY";
      const submissionMode = "submissionMode" in item ? item.submissionMode : "CONFIRM";
      const mediaCount = "mediaCount" in item ? item.mediaCount : 0;
      return {
        id: item.assignmentId,
        title: item.title,
        source: isFamily ? "家庭" : "共育分组",
        academic: ACADEMIC_LABELS[item.academicState] || item.academicState,
        submittedAt: item.submittedAt || "",
        mediaCount,
        batchEligible: isFamily && submissionMode === "CONFIRM" && mediaCount === 0,
      };
    });
    page.setData({
      items: rows,
      batchEligibleIds: rows.filter((row) => row.batchEligible).map((row) => row.id),
    });
  } catch (error) {
    if (generation !== pinGeneration()) return;
    if (isPinError(error)) {
      clearParentPin();
      page.setData({ pinRequired: true });
      return;
    }
    showError(error);
    page.setData({ error: error instanceof Error ? error.message : "加载失败" });
  } finally {
    page.setData({ loading: false });
  }
}
Page({
  data: {
    pinRequired: false,
    children: [],
    items: [],
    batchEligibleIds: [] as string[],
    batching: false,
    selectedChildId: "",
    selectedName: "",
    selectionRequired: true,
    selectionMessage: "请选择要操作的孩子",
    selectionAction: "选择孩子",
    loading: true,
    error: "",
  },
  async onShow() {
    await load(this);
  },
  async unlocked() {
    await load(this);
  },
  onUnload() {
    clearParentPin();
  },
  onHide() {
    this.setData({ items: [], batchEligibleIds: [], pinRequired: false, loading: true });
  },
  async approveBatch() {
    if (this.data.batching || this.data.selectionRequired || !this.data.selectedChildId) return;
    const ids = (this.data.batchEligibleIds as string[]) || [];
    if (!ids.length) return;
    const childId = String(this.data.selectedChildId);
    this.setData({ batching: true });
    const generation = pinGeneration();
    let approved = 0;
    let failed = 0;
    try {
      for (const assignmentId of ids) {
        if (generation !== pinGeneration()) return;
        try {
          await childCommand(childId, "FAMILY_REVIEW", {
            assignmentId,
            decision: "APPROVE",
            note: "一键确认完成",
          });
          approved += 1;
        } catch (error) {
          if (isPinError(error)) {
            clearParentPin();
            this.setData({ pinRequired: true, items: [], batchEligibleIds: [] });
            return;
          }
          failed += 1;
        }
      }
      await load(this);
      wx.showToast({
        icon: failed === 0 ? "success" : "none",
        title:
          failed === 0
            ? `已确认 ${approved} 项打卡任务`
            : `已确认 ${approved} 项，${failed} 项失败`,
      });
    } finally {
      this.setData({ batching: false });
    }
  },
  openSelection() {
    openSelection(this);
  },
  open(event: { currentTarget: { dataset: { id?: string } } }) {
    if (event.currentTarget.dataset.id)
      guardedNavigate(
        this,
        `/pages/parent/review-detail/index?id=${encodeURIComponent(event.currentTarget.dataset.id)}&childId=${encodeURIComponent(String(this.data.selectedChildId))}`,
      );
  },
  async selectChild(event: { currentTarget: { dataset: { id?: string } } }) {
    if (this.data.loading || this.data.batching || !event.currentTarget.dataset.id) return;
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
