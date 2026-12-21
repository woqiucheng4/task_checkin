import { loadMediaUrls } from "../../../services/media-viewer.js";
import { command, showError } from "../../../services/session-runtime.js";
import type { SubmissionService } from "../../../../src/application/submission-service.js";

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

async function review(page: MiniPageInstance, decision: "APPROVE" | "REVISION_REQUIRED") {
  if (page.data.working || !page.data.canReview) return;
  const note = String(page.data.note || "").trim();
  if (decision === "REVISION_REQUIRED" && !note) {
    wx.showToast({ icon: "none", title: "请填写具体订正建议" });
    return;
  }
  page.setData({ working: true });
  try {
    await command("ACADEMIC_REVIEW", {
      assignmentId: page.data.assignmentId,
      decision,
      ...(note ? { note } : {}),
    });
    wx.showToast({
      icon: "success",
      title: decision === "APPROVE" ? "学习评价已通过" : "已发出订正要求",
    });
    wx.navigateBack();
  } catch (error) {
    showError(error);
  } finally {
    page.setData({ working: false });
  }
}
Page({
  data: {
    assignmentId: "",
    note: "",
    title: "",
    childLabel: "",
    submissionText: "",
    mediaAssetIds: [] as string[],
    mediaCount: 0,
    mediaLoaded: false,
    mediaLoading: false,
    expiredCount: 0,
    images: [] as string[],
    audios: [] as string[],
    playingAudio: "",
    canReview: false,
    working: false,
    submittedAt: "",
  },
  async onLoad(query: { id?: string }) {
    if (!query.id) return;
    this.setData({ assignmentId: query.id });
    try {
      const detail = await command<Awaited<ReturnType<SubmissionService["detail"]>>>(
        "GET_ASSIGNMENT_DETAIL",
        { assignmentId: query.id },
      );
      const mediaAssetIds = [...(detail.submission?.mediaAssetIds || [])];
      this.setData({
        title: detail.title,
        childLabel: detail.childLabel,
        submissionText:
          detail.submission?.text || (detail.submission ? "孩子已确认完成" : "尚未提交"),
        mediaAssetIds,
        mediaCount: mediaAssetIds.length,
        mediaLoaded: false,
        expiredCount: 0,
        images: [],
        audios: [],
        submittedAt: detail.submission?.submittedAt || "",
        canReview:
          detail.source !== "FAMILY" &&
          detail.taskState === "SUBMITTED" &&
          detail.academicState === "PENDING",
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
  editNote(event: { detail: { value?: string } }) {
    this.setData({ note: event.detail.value || "" });
  },
  async approve() {
    await review(this, "APPROVE");
  },
  async revise() {
    await review(this, "REVISION_REQUIRED");
  },
});
