import type { ReviewQueueView } from "../../../../src/application/presentation-models.js";
import { navigate } from "../../../services/page-runtime.js";
import {
  accountShell,
  command,
  selectedChild,
  selectChild,
  showError,
} from "../../../services/session-runtime.js";

const ACADEMIC_LABELS: Record<string, string> = {
  NOT_REQUIRED: "家庭任务",
  PENDING: "等待老师审核",
  APPROVED: "老师已通过",
  REVISION_REQUIRED: "老师要求订正",
  EXCUSED: "已免除",
};

async function load(page: MiniPageInstance) {
  try {
    const shell = await accountShell();
    const childId = await selectedChild();
    const queue = await command<ReviewQueueView>("GET_REVIEW_QUEUE", { kind: "FAMILY", childId });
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
      children: shell.families
        .flatMap((f) => f.children)
        .map((c) => ({ id: c.id, name: c.nickname })),
      selected: childId,
      items: rows,
      batchEligibleIds: rows.filter((row) => row.batchEligible).map((row) => row.id),
    });
  } catch (error) {
    showError(error);
  }
}
Page({
  data: {
    children: [],
    items: [],
    batchEligibleIds: [] as string[],
    batching: false,
    selected: "",
  },
  onShow() {
    void load(this);
  },
  open(event: { currentTarget: { dataset: { id?: string } } }) {
    if (event.currentTarget.dataset.id)
      navigate(`/pages/parent/review-detail/index?id=${event.currentTarget.dataset.id}`);
  },
  async approveBatch() {
    if (this.data.batching) return;
    const ids = (this.data.batchEligibleIds as string[]) || [];
    if (!ids.length) return;
    this.setData({ batching: true });
    let approved = 0;
    let failed = 0;
    try {
      for (const assignmentId of ids) {
        try {
          await command("FAMILY_REVIEW", {
            assignmentId,
            decision: "APPROVE",
            note: "一键确认完成",
          });
          approved += 1;
        } catch {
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
