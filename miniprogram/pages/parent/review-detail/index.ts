import { clearParentPin, pinGeneration } from "../../../services/parent-pin-session.js";
import { isPinError } from "../../../services/command-error.js";
import { loadMediaUrls } from "../../../services/media-viewer.js";
import { showError } from "../../../services/session-runtime.js";
import {
  childCommand,
  invalidateChangedChild,
  loadAssignment,
  openSelection,
  requireCurrentChild,
} from "../child-context.js";

type AudioPlayer = ReturnType<NonNullable<typeof wx.createInnerAudioContext>>;

let activeAudio: AudioPlayer | undefined;

function stopActiveAudio(page?: MiniPageInstance) {
  if (activeAudio) {
    const current = activeAudio;
    activeAudio = undefined;
    try {
      current.stop?.();
    } finally {
      current.destroy();
    }
  }
  if (page) page.setData({ playingAudio: "" });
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

async function review(page: MiniPageInstance, decision: string) {
  if (page.data.working || !page.data.ready || !page.data.canReview) return;
  const started = pinGeneration();
  page.setData({ working: true });
  try {
    await childCommand(String(page.data.selectedChildId), "FAMILY_REVIEW", {
      assignmentId: page.data.assignmentId,
      decision,
      note: page.data.note,
    });
    if (started !== pinGeneration() || page.data.reload) return;
    wx.showToast({
      icon: "success",
      title: decision === "APPROVE" ? "已确认完成" : "已保存审核结果",
    });
    wx.navigateBack();
  } catch (error) {
    if (started !== pinGeneration() || page.data.reload || promptPin(page, error)) return;
    showError(error);
    await invalidateChangedChild(page);
  } finally {
    page.setData({ working: false });
  }
}
function promptPin(page: MiniPageInstance, error: unknown) {
  if (!isPinError(error)) return false;
  clearParentPin();
  stopActiveAudio(page);
  page.setData({
    pinRequired: true,
    ready: false,
    canReview: false,
    images: [],
    audios: [],
    submissionText: "",
    mediaAssetIds: [],
  });
  return true;
}
async function loadReview(page: MiniPageInstance) {
  const generation = pinGeneration();
  const query = page.data.route as { id?: string; childId?: string };
  page.setData({ loading: true, error: "", pinRequired: false, reload: false });
  try {
    const task = await loadAssignment(page, query, "GET_PARENT_REVIEW_DETAIL");
    if (!task) return;
    const childId = String(page.data.selectedChildId);
    const mediaAssetIds = [...(task.submission?.mediaAssetIds ?? [])];
    await requireCurrentChild(childId);
    if (generation !== pinGeneration()) return;
    page.setData({
      ready: true,
      title: task.title,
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
      audios: [],
      canReview:
        task.source === "FAMILY" &&
        task.taskState === "SUBMITTED" &&
        task.rewardState !== "GRANTED" &&
        task.rewardState !== "WAIVED",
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
    if (generation !== pinGeneration() || promptPin(page, error)) return;
    page.setData({
      ready: false,
      canReview: false,
      error: error instanceof Error ? error.message : "加载失败",
    });
    showError(error);
  } finally {
    page.setData({ loading: false });
  }
}
Page({
  data: {
    pinRequired: false,
    children: [],
    selectedChildId: "",
    selectedName: "",
    selectionRequired: true,
    selectionMessage: "请选择要操作的孩子",
    selectionAction: "选择孩子",
    ready: false,
    loading: true,
    error: "",
    assignmentId: "",
    note: "",
    source: "FAMILY",
    title: "",
    childLabel: "",
    state: "",
    stateLabel: "",
    working: false,
    canReview: false,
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
  async onLoad(query: { id?: string; childId?: string }) {
    this.setData({ route: query });
    await loadReview(this);
  },
  async unlocked() {
    await loadReview(this);
  },
  onHide() {
    stopActiveAudio(this);
    this.setData({
      ready: false,
      canReview: false,
      pinRequired: false,
      loading: true,
      images: [],
      audios: [],
      submissionText: "",
      mediaAssetIds: [],
      reload: true,
    });
  },
  async viewPhotos() {
    if (this.data.mediaLoading || !this.data.ready) return;
    const assetIds = (this.data.mediaAssetIds as string[]) || [];
    if (!assetIds.length) return;
    const childId = String(this.data.selectedChildId);
    const generation = pinGeneration();
    this.setData({ mediaLoading: true });
    try {
      const { urls, audioUrls, expiredCount } = await loadMediaUrls(assetIds, (assetId) =>
        childCommand<{ downloadUrl?: string; mimeType?: string }>(childId, "READ_MEDIA_ASSET", {
          assetId,
        }),
      );
      await requireCurrentChild(childId);
      if (generation !== pinGeneration() || !this.data.ready) return;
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
      await invalidateChangedChild(this);
    } finally {
      this.setData({ mediaLoading: false });
    }
  },
  previewPhoto(event: { currentTarget: { dataset: { url?: string } } }) {
    const urls = (this.data.images as string[]) || [];
    const current = event.currentTarget.dataset.url || urls[0];
    if (current && typeof wx !== "undefined" && typeof wx.previewImage === "function") {
      wx.previewImage({ urls, current });
    }
  },
  playAudio(event: { currentTarget: { dataset: { url?: string } } }) {
    const url = event.currentTarget.dataset.url;
    if (!url || typeof wx === "undefined" || typeof wx.createInnerAudioContext !== "function") {
      wx.showToast({ icon: "none", title: "当前环境暂不支持语音播放" });
      return;
    }
    if (this.data.playingAudio === url && activeAudio) {
      stopActiveAudio(this);
      return;
    }
    stopActiveAudio(this);
    const audio = wx.createInnerAudioContext();
    activeAudio = audio;
    audio.src = url;
    this.setData({ playingAudio: url });
    audio.onEnded(() => {
      if (activeAudio === audio) {
        activeAudio = undefined;
        this.setData({ playingAudio: "" });
      }
      audio.destroy();
    });
    audio.onError(() => {
      if (activeAudio === audio) {
        activeAudio = undefined;
        this.setData({ playingAudio: "" });
      }
      audio.destroy();
      wx.showToast({ icon: "none", title: "语音播放失败" });
    });
    audio.play();
  },
  onUnload() {
    stopActiveAudio(this);
  },
  async onShow() {
    if (this.data.reload) await loadReview(this);
    else if (this.data.ready) await invalidateChangedChild(this);
  },
  openSelection() {
    openSelection(this);
  },
  editNote(event: { detail: { value?: string } }) {
    this.setData({ note: event.detail.value || "" });
  },
  async approve() {
    await review(this, "APPROVE");
  },
  async revise() {
    await review(this, "REVISION_REQUIRED");
  },
  async waive() {
    await review(this, "WAIVE");
  },
});
