import { loadMediaUrls } from "../../../services/media-viewer.js";
import { command, showError } from "../../../services/session-runtime.js";
import type { SubmissionService } from "../../../../src/application/submission-service.js";
async function review(page: MiniPageInstance, decision: string) {
  if (page.data.working || !page.data.canReview) return;
  page.setData({ working: true });
  try {
    await command("FAMILY_REVIEW", {
      assignmentId: page.data.assignmentId,
      decision,
      note: page.data.note,
    });
    wx.showToast({
      icon: "success",
      title: decision === "APPROVE" ? "已确认完成" : "已保存审核结果",
    });
    wx.navigateBack();
  } catch (error) {
    showError(error);
  } finally {
    page.setData({ working: false });
  }
}
const TASK_STATE_LABELS: Record<string, string> = {
  PENDING: "待提交",
  SUBMITTED: "待确认",
  APPROVED: "已完成",
  REVISION_REQUIRED: "需订正",
  EXCUSED: "已免除",
  EXPIRED: "已过期",
  CANCELLED: "已取消",
};

Page({
  data: {
    assignmentId: "",
    taskId: "",
    note: "",
    source: "FAMILY",
    title: "",
    description: "",
    childLabel: "",
    state: "",
    stateLabel: "",
    working: false,
    canReview: false,
    canExcuse: false,
    canCancel: false,
    submissionText: "",
    mediaAssetIds: [] as string[],
    mediaCount: 0,
    mediaLoaded: false,
    mediaLoading: false,
    expiredCount: 0,
    images: [] as string[],
    audios: [] as string[],
    playingAudio: "",
    academicLabel: "",
  },
  async onLoad(query: { id?: string }) {
    if (!query.id) return;
    this.setData({ assignmentId: query.id });
    try {
      const task = await command<Awaited<ReturnType<SubmissionService["detail"]>>>(
        "GET_ASSIGNMENT_DETAIL",
        { assignmentId: query.id },
      );
      const mediaAssetIds = [...(task.submission?.mediaAssetIds ?? [])];
      const isPendingFamily = task.source === "FAMILY" && task.taskState === "PENDING";
      this.setData({
        taskId: task.taskId || "",
        title: task.title,
        description: task.description || "",
        childLabel: task.childLabel,
        source: task.source,
        state: task.taskState,
        stateLabel: TASK_STATE_LABELS[task.taskState] || task.taskState,
        submissionText:
          task.submission?.text || (task.submission ? "孩子已确认完成" : "孩子尚未提交"),
        mediaAssetIds,
        mediaCount: mediaAssetIds.length,
        mediaLoaded: false,
        expiredCount: 0,
        images: [],
        canReview:
          task.taskState === "SUBMITTED" &&
          task.rewardState !== "GRANTED" &&
          task.rewardState !== "WAIVED",
        canExcuse: isPendingFamily,
        canCancel: isPendingFamily && Boolean(task.taskId),
        academicLabel:
          (
            {
              NOT_REQUIRED: "无需老师审核",
              PENDING: "等待老师审核",
              APPROVED: "老师已通过",
              REVISION_REQUIRED: "老师要求订正",
              EXCUSED: "已免除",
            } as Record<string, string>
          )[task.academicState] || task.academicState,
      });
    } catch (error) {
      showError(error);
    }
  },
  async viewPhotos() {
    if (this.data.mediaLoading) return;
    const assetIds = (this.data.mediaAssetIds as string[]) || [];
    if (!assetIds.length) return;
    this.setData({ mediaLoading: true });
    try {
      const { urls, audioUrls, expiredCount } = await loadMediaUrls(assetIds, (assetId) =>
        command<{ downloadUrl?: string; mimeType?: string }>("READ_MEDIA_ASSET", { assetId }),
      );
      this.setData({
        images: [...urls],
        audios: [...audioUrls],
        mediaLoaded: true,
        expiredCount,
      });
      const first = urls[0];
      if (first && typeof wx !== "undefined" && typeof wx.previewImage === "function") {
        wx.previewImage({ urls, current: first });
      }
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ mediaLoading: false });
    }
  },
  playAudio(event: { currentTarget: { dataset: { url?: string } } }) {
    const url = event.currentTarget.dataset.url;
    if (!url || typeof wx === "undefined" || typeof wx.createInnerAudioContext !== "function") {
      wx.showToast({ icon: "none", title: "当前环境暂不支持语音播放" });
      return;
    }
    const audio = wx.createInnerAudioContext();
    audio.src = url;
    this.setData({ playingAudio: url });
    audio.onEnded(() => {
      this.setData({ playingAudio: "" });
      audio.destroy();
    });
    audio.onError(() => {
      this.setData({ playingAudio: "" });
      audio.destroy();
      wx.showToast({ icon: "none", title: "语音播放失败" });
    });
    audio.play();
  },
  previewPhoto(event: { currentTarget: { dataset: { url?: string } } }) {
    const urls = (this.data.images as string[]) || [];
    const current = event.currentTarget.dataset.url || urls[0];
    if (current && typeof wx !== "undefined" && typeof wx.previewImage === "function") {
      wx.previewImage({ urls, current });
    }
  },
  editNote(event: { detail: { value?: string } }) {
    this.setData({ note: event.detail.value || "" });
  },
  approve() {
    void review(this, "APPROVE");
  },
  revise() {
    void review(this, "REVISION_REQUIRED");
  },
  waive() {
    void review(this, "WAIVE");
  },
  async excuse() {
    if (this.data.working || !this.data.canExcuse) return;
    this.setData({ working: true });
    try {
      await command("MARK_TASK_EXCUSED", { assignmentId: this.data.assignmentId });
      wx.showToast({ icon: "success", title: "已设为今日免除" });
      wx.navigateBack();
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
    }
  },
  async cancelTask() {
    if (this.data.working || !this.data.canCancel || !this.data.taskId) return;
    this.setData({ working: true });
    try {
      await command("CANCEL_TASK", { taskId: this.data.taskId });
      wx.showToast({ icon: "success", title: "任务已取消" });
      wx.navigateBack();
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
    }
  },
});
