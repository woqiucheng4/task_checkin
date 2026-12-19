import {
  command,
  selectedChild,
  selectedFamily,
  showError,
} from "../../../services/session-runtime.js";
import type { FamilyWishView } from "../../../../src/application/wish-service.js";

async function load(page: MiniPageInstance) {
  const childId = await selectedChild();
  const family = await selectedFamily();
  const view = await command<FamilyWishView>("GET_FAMILY_WISHES", { childId });
  const fruits = view.fruits.map((f) => ({
    ...f,
    name:
      (
        { "starter-apple": "苹果", "ordinary-pear": "梨", "rare-orange": "橙子" } as Record<
          string,
          string
        >
      )[f.catalogId] || "果实",
    available: f.quantity - f.reservedQuantity,
  }));
  page.setData({
    nickname: family.children.find((c) => c.id === childId)?.nickname || "",
    wishes: view.wishes
      .filter((w) => w.status !== "ARCHIVED")
      .map((w) => ({
        ...w,
        fruits: fruits.map((f) => ({
          ...f,
          reserved: view.links
            .filter((l) => l.wishId === w.id && l.fruitCollectionId === f.id)
            .reduce((sum, l) => sum + (l.action === "RESERVED" ? l.quantity : -l.quantity), 0),
        })),
        progress: view.links
          .filter((l) => l.wishId === w.id)
          .reduce((sum, l) => sum + (l.action === "RESERVED" ? l.quantity : -l.quantity), 0),
      })),
  });
}
async function mutate(
  page: MiniPageInstance,
  action: "LINK_FRUIT" | "UNLINK_FRUIT" | "FULFILL_WISH" | "UPDATE_WISH" | "ARCHIVE_WISH",
  payload: Record<string, unknown>,
) {
  if (page.data.working) return;
  page.setData({ working: true });
  try {
    await command(action, payload);
    await load(page);
    wx.showToast({ icon: "success", title: "已保存" });
  } catch (error) {
    showError(error);
  } finally {
    page.setData({ working: false });
  }
}
Page({
  data: {
    creating: false,
    editingId: "",
    editingTitle: "",
    fulfillingId: "",
    fulfillmentNote: "",
    working: false,
    title: "",
    nickname: "",
    wishes: [],
  },
  async onShow() {
    try {
      await load(this);
    } catch (error) {
      showError(error);
    }
  },
  beginCreate() {
    this.setData({ creating: true, editingId: "", editingTitle: "" });
  },
  editTitle(event: { detail: { value?: string } }) {
    this.setData({ title: event.detail.value || "" });
  },
  beginEdit(event: { currentTarget: { dataset: { id?: string; title?: string } } }) {
    const { id, title } = event.currentTarget.dataset;
    if (!id) return;
    this.setData({ creating: false, editingId: id, editingTitle: title || "" });
  },
  editWishTitle(event: { detail: { value?: string } }) {
    this.setData({ editingTitle: event.detail.value || "" });
  },
  cancelEdit() {
    this.setData({ editingId: "", editingTitle: "" });
  },
  async saveEdit() {
    const wishId = String(this.data.editingId || "");
    const title = String(this.data.editingTitle || "").trim();
    if (!wishId) return;
    if (!title) {
      wx.showToast({ icon: "none", title: "请填写愿望" });
      return;
    }
    await mutate(this, "UPDATE_WISH", { wishId, title });
    this.setData({ editingId: "", editingTitle: "" });
  },
  async archive(event: { currentTarget: { dataset: { id?: string } } }) {
    const wishId = event.currentTarget.dataset.id;
    if (wishId) await mutate(this, "ARCHIVE_WISH", { wishId });
  },
  async createWish() {
    if (this.data.working) return;
    const title = String(this.data.title || "").trim();
    if (!title) {
      wx.showToast({ icon: "none", title: "请填写愿望" });
      return;
    }
    this.setData({ working: true });
    try {
      await command("CREATE_WISH", { childId: await selectedChild(), title });
      this.setData({ creating: false, title: "" });
      await load(this);
      wx.showToast({ icon: "success", title: "愿望已保存" });
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
    }
  },
  beginFulfill(event: { currentTarget: { dataset: { id?: string } } }) {
    const id = event.currentTarget.dataset.id;
    if (id) this.setData({ fulfillingId: id, fulfillmentNote: "" });
  },
  editFulfillmentNote(event: { detail: { value?: string } }) {
    this.setData({ fulfillmentNote: event.detail.value || "" });
  },
  cancelFulfill() {
    this.setData({ fulfillingId: "", fulfillmentNote: "" });
  },
  async confirmFulfill() {
    const wishId = String(this.data.fulfillingId || "");
    if (!wishId) return;
    const note = String(this.data.fulfillmentNote || "").trim();
    await mutate(this, "FULFILL_WISH", { wishId, ...(note ? { note } : {}) });
    this.setData({ fulfillingId: "", fulfillmentNote: "" });
  },
  async fulfill(event: { currentTarget: { dataset: { id?: string } } }) {
    if (event.currentTarget.dataset.id)
      await mutate(this, "FULFILL_WISH", { wishId: event.currentTarget.dataset.id });
  },
  async linkFruit(event: {
    currentTarget: { dataset: { wish?: string; fruit?: string; release?: boolean } };
  }) {
    const { wish, fruit, release } = event.currentTarget.dataset;
    if (wish && fruit)
      await mutate(this, release ? "UNLINK_FRUIT" : "LINK_FRUIT", {
        wishId: wish,
        fruitCollectionId: fruit,
        quantity: 1,
      });
  },
});
