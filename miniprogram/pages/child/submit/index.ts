import { ChildController } from "../../../controllers/child-controller.js";
import { childClient, taskDetail, showError } from "../../../services/session-runtime.js";
import {
  MAX_AUDIO_SECONDS,
  MAX_IMAGES_PER_SUBMISSION,
  readCompressedBase64,
  uploadAudioEvidence,
  uploadEvidence,
} from "../../../services/upload-evidence.js";

const controller = new ChildController(childClient);
let celebrationTimer: ReturnType<typeof setTimeout> | undefined;

Page({
  data: {
    assignmentId: "",
    celebrating: false,
    mediaAssetIds: [] as string[],
    imageAssetIds: [] as string[],
    previewImages: [] as string[],
    audioAssetId: "",
    audioSeconds: 0,
    recording: false,
    maxImages: MAX_IMAGES_PER_SUBMISSION,
    mode: "CONFIRM",
    previewImage: "",
    revision: false,
    submitting: false,
    uploading: false,
    text: "",
  },
  onUnload() {
    if (celebrationTimer !== undefined) {
      clearTimeout(celebrationTimer);
      celebrationTimer = undefined;
    }
  },
  finishCelebration() {
    if (celebrationTimer !== undefined) {
      clearTimeout(celebrationTimer);
      celebrationTimer = undefined;
    }
    this.setData({ celebrating: false });
    wx.redirectTo({ url: `/pages/child/task/index?id=${this.data.assignmentId}&state=submitted` });
  },
  async onLoad(query: { readonly id?: string; readonly revision?: string }) {
    this.setData({
      ...(query.id === undefined ? {} : { assignmentId: query.id }),
      revision: query.revision === "1",
    });
    if (query.id) {
      try {
        const task = await taskDetail(query.id);
        this.setData({ mode: task.submissionMode });
      } catch (error) {
        showError(error);
      }
    }
  },
  chooseMode(event: { readonly currentTarget: { readonly dataset: { readonly mode?: string } } }) {
    const mode = event.currentTarget.dataset.mode;
    if (mode !== undefined) this.setData({ mode });
  },
  editText(event: { readonly detail: { readonly value?: string } }) {
    this.setData({ text: event.detail.value ?? "" });
  },
  async choosePhoto() {
    if (this.data.uploading || this.data.submitting) return;
    const currentImages = (this.data.previewImages as string[]) || [];
    const currentIds = (this.data.imageAssetIds as string[]) || [];
    const remaining = MAX_IMAGES_PER_SUBMISSION - currentIds.length;
    if (remaining <= 0) {
      wx.showToast({ icon: "none", title: `最多上传 ${MAX_IMAGES_PER_SUBMISSION} 张照片` });
      return;
    }
    this.setData({ uploading: true });
    try {
      const selection = await wx.chooseMedia({
        count: remaining,
        mediaType: ["image"],
        sourceType: ["album", "camera"],
        sizeType: ["compressed"],
      });
      const nextPreview = [...currentImages];
      const nextIds = [...currentIds];
      for (const file of selection.tempFiles) {
        if (!file?.tempFilePath || nextIds.length >= MAX_IMAGES_PER_SUBMISSION) continue;
        const base64 = await readCompressedBase64(file.tempFilePath);
        const mediaId = await uploadEvidence(childClient, String(this.data.assignmentId), base64);
        nextPreview.push(file.tempFilePath);
        nextIds.push(mediaId);
      }
      const audioId = String(this.data.audioAssetId || "");
      this.setData({
        previewImage: nextPreview[0] || "",
        previewImages: nextPreview,
        imageAssetIds: nextIds,
        mediaAssetIds: [...nextIds, ...(audioId ? [audioId] : [])],
      });
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ uploading: false });
    }
  },
  removePhoto(event: {
    readonly currentTarget: { readonly dataset: { readonly index?: number } };
  }) {
    const index = Number(event.currentTarget.dataset.index);
    const nextPreview = [...((this.data.previewImages as string[]) || [])];
    const nextIds = [...((this.data.imageAssetIds as string[]) || [])];
    if (!Number.isInteger(index) || index < 0 || index >= nextIds.length) return;
    nextPreview.splice(index, 1);
    nextIds.splice(index, 1);
    const audioId = String(this.data.audioAssetId || "");
    this.setData({
      previewImage: nextPreview[0] || "",
      previewImages: nextPreview,
      imageAssetIds: nextIds,
      mediaAssetIds: [...nextIds, ...(audioId ? [audioId] : [])],
    });
  },
  toggleRecord() {
    if (this.data.uploading || this.data.submitting) return;
    if (typeof wx === "undefined" || typeof wx.getRecorderManager !== "function") {
      wx.showToast({ icon: "none", title: "当前环境暂不支持录音" });
      return;
    }
    const recorder = wx.getRecorderManager();
    if (this.data.recording) {
      recorder.stop();
      return;
    }
    recorder.onStop(async (res) => {
      this.setData({ recording: false, uploading: true });
      try {
        const base64 = wx.getFileSystemManager().readFileSync(res.tempFilePath, "base64");
        const audioAssetId = await uploadAudioEvidence(
          childClient,
          String(this.data.assignmentId),
          base64,
          "mp3",
        );
        const imageIds = (this.data.imageAssetIds as string[]) || [];
        this.setData({
          audioAssetId,
          audioSeconds: Math.max(1, Math.min(MAX_AUDIO_SECONDS, Math.round(res.duration / 1000))),
          mediaAssetIds: [...imageIds, audioAssetId],
        });
        wx.showToast({ icon: "success", title: "语音已上传" });
      } catch (error) {
        showError(error);
      } finally {
        this.setData({ uploading: false });
      }
    });
    recorder.onError(() => {
      this.setData({ recording: false });
      wx.showToast({ icon: "none", title: "录音失败，请检查麦克风权限" });
    });
    this.setData({ recording: true });
    recorder.start({
      duration: MAX_AUDIO_SECONDS * 1000,
      sampleRate: 16000,
      numberOfChannels: 1,
      encodeBitRate: 24000,
      format: "mp3",
    });
  },
  removeAudio() {
    const imageIds = (this.data.imageAssetIds as string[]) || [];
    this.setData({
      audioAssetId: "",
      audioSeconds: 0,
      mediaAssetIds: [...imageIds],
    });
  },
  async submit() {
    if (this.data.submitting || this.data.uploading) return;
    this.setData({ submitting: true });
    const mode = String(this.data.mode) as "CONFIRM" | "TEXT" | "PHOTO" | "TEXT_AND_PHOTO";
    const input = {
      assignmentId: String(this.data.assignmentId),
      mediaAssetIds: this.data.mediaAssetIds as readonly string[],
      mode,
      text: String(this.data.text ?? ""),
    };
    if (this.data.revision === true) await controller.supplement(input);
    else await controller.submit(input);
    const state = controller.current();
    this.setData({ submitting: false });
    if (state.status === "success") {
      this.setData({ celebrating: true });
      celebrationTimer = setTimeout(() => {
        celebrationTimer = undefined;
        this.setData({ celebrating: false });
        wx.redirectTo({ url: `/pages/child/task/index?id=${input.assignmentId}&state=submitted` });
      }, 1500);
    } else {
      wx.showToast({ icon: "none", title: state.notice });
    }
  },
});
