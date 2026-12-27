import { dashboard } from "../../../services/session-runtime.js";
import { clearParentPin } from "../../../services/parent-pin-session.js";
import { childSelection, openSelection } from "../child-context.js";

Page({
  data: {
    loading: true,
    selectedChildId: "",
    selectedName: "",
    selectionRequired: true,
    selectionMessage: "请选择孩子",
    error: "",
    saved: false,
  },
  async onShow() {
    clearParentPin();
    this.setData({ loading: true, error: "", saved: false });
    try {
      this.setData(childSelection(await dashboard()));
    } catch (error) {
      this.setData({ error: error instanceof Error ? error.message : "加载失败" });
    } finally {
      this.setData({ loading: false });
    }
  },
  onHide() {
    clearParentPin();
    this.setData({ loading: true });
  },
  onUnload() {
    clearParentPin();
  },
  unlocked() {
    clearParentPin();
    this.setData({ saved: true });
  },
  openSelection() {
    openSelection(this);
  },
  back() {
    wx.navigateBack();
  },
});
