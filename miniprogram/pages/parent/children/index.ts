import { pendingChildRequest, finishChildRequest } from "../../../services/add-child-intent.js";
import {
  accountShell,
  command,
  selectChild,
  selectedChild,
  selectedFamily,
  showError,
} from "../../../services/session-runtime.js";
async function load(page: MiniPageInstance) {
  page.setData({ loading: true, error: "" });
  try {
    const [family, selectedId] = await Promise.all([selectedFamily(), selectedChild()]);
    page.setData({
      isAdmin: family.role === "FAMILY_ADMIN",
      familyId: family.id,
      familyName: family.name,
      children: family.children,
      selectedChildId: selectedId,
    });
  } catch (error) {
    page.setData({ error: error instanceof Error ? error.message : "孩子资料加载失败" });
    showError(error);
  } finally {
    page.setData({ loading: false });
  }
}

Page({
  data: {
    loading: true,
    working: false,
    error: "",
    familyId: "",
    familyName: "",
    children: [],
    selectedChildId: "",
    newChildName: "",
    adding: false,
    editingChildId: "",
    editingNickname: "",
  },
  async onShow() {
    await load(this);
  },
  editNewChildName(event: { detail: { value?: string } }) {
    this.setData({ newChildName: event.detail.value || "" });
  },
  async chooseChild(event: { currentTarget: { dataset: { id?: string } } }) {
    const id = String(event.currentTarget.dataset.id || "");
    if (!id || this.data.working || this.data.loading || id === this.data.selectedChildId) return;
    this.setData({ working: true });
    try {
      await selectChild(id);
      this.setData({ editingChildId: "", adding: false, selectedChildId: id });
      wx.showToast({ icon: "success", title: "已切换孩子" });
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
    }
  },
  toggleAdd() {
    this.setData({ adding: !this.data.adding, newChildName: "", editingChildId: "" });
  },
  startEdit(event: { currentTarget: { dataset: { id?: string; nickname?: string } } }) {
    if (this.data.working) return;
    const id = String(event.currentTarget.dataset.id || "");
    if (!id) return;
    this.setData({
      adding: false,
      editingChildId: id,
      editingNickname: event.currentTarget.dataset.nickname || "",
    });
  },
  cancelEdit() {
    this.setData({ editingChildId: "", editingNickname: "" });
  },
  editChildNickname(event: { detail: { value?: string } }) {
    this.setData({ editingNickname: event.detail.value || "" });
  },
  async addChild() {
    const nickname = String(this.data.newChildName || "").trim();
    if (!nickname) return wx.showToast({ icon: "none", title: "请填写孩子昵称" });
    if (this.data.working || !this.data.familyId) return;
    this.setData({ working: true });
    try {
      const child = await command<{ id: string }>(
        "ADD_CHILD",
        { familyId: this.data.familyId, nickname },
        undefined,
        pendingChildRequest(String(this.data.familyId), nickname),
      );
      await accountShell(true);
      await selectChild(child.id);
      finishChildRequest();
      this.setData({ adding: false, newChildName: "" });
      await load(this);
      wx.showToast({ icon: "success", title: "孩子已添加" });
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
    }
  },
  async saveChild() {
    const childId = String(this.data.editingChildId || "");
    const nickname = String(this.data.editingNickname || "").trim();
    if (!childId || !nickname) return wx.showToast({ icon: "none", title: "请填写孩子昵称" });
    if (this.data.working || !this.data.familyId) return;
    this.setData({ working: true });
    try {
      await command("UPDATE_CHILD", { childId, familyId: this.data.familyId, nickname });
      await accountShell(true);
      this.setData({ editingChildId: "", editingNickname: "" });
      await load(this);
      wx.showToast({ icon: "success", title: "已保存" });
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
    }
  },
});
