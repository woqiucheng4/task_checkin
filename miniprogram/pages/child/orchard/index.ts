import { ChildController } from "../../../controllers/child-controller.js";
import { buildNavigation, resolveChildTreeAsset } from "../../../presentation/page-models.js";
import { navigate, replace } from "../../../services/page-runtime.js";
import {
  childClient,
  command,
  selectedChild,
  dashboard,
  showError,
} from "../../../services/session-runtime.js";
import type { OrchardView } from "../../../../src/application/orchard-service.js";

const controller = new ChildController(childClient);

function resolveOrchardAsset(
  current: OrchardView["currentTree"],
  target: number,
  treeName: string,
): string {
  if (!current) return "/assets/orchard/apple-seed.webp";
  if (current.status === "MATURE") {
    const id = String(current.catalogId || "");
    if (id.includes("pear") || treeName.includes("梨")) return "/assets/orchard/pear-mature.webp";
    if (id.includes("orange") || treeName.includes("橙"))
      return "/assets/orchard/orange-mature.webp";
    return "/assets/orchard/apple-mature.webp";
  }
  return resolveChildTreeAsset({
    progress: current.progress,
    status: current.status,
    threshold: target,
  });
}

async function load(page: MiniPageInstance) {
  page.setData({ loading: true, ready: false, selecting: false });
  try {
    const childId = await selectedChild();
    const view = await command<OrchardView>("GET_CHILD_ORCHARD", {}, { mode: "CHILD", childId });
    const home = await dashboard();
    const current = view.currentTree;
    const target = home.currentTree?.threshold || 6;
    const treeName = home.currentTree?.name || "选择第一棵果树";
    const density =
      typeof wx !== "undefined" &&
      typeof wx.getStorageSync === "function" &&
      wx.getStorageSync("task_checkin_density") === "UPPER_PRIMARY"
        ? "density--upper"
        : "density--lower";
    page.setData({
      ready: true,
      densityClass: density,
      treeId: current?.id || "",
      current: current?.progress || 0,
      target,
      progress: current ? Math.min(100, (current.progress / target) * 100) : 0,
      selecting: !current,
      mature: current?.status === "MATURE",
      nickname: home.selectedChild.nickname,
      treeName,
      stage: current?.stage || "等待种植",
      asset: resolveOrchardAsset(current, target, treeName),
      collection: [
        { id: "starter-apple", name: "苹果", asset: "/assets/orchard/apple-mature.webp" },
        { id: "ordinary-pear", name: "梨", asset: "/assets/orchard/pear-mature.webp" },
        { id: "rare-orange", name: "橙子", asset: "/assets/orchard/orange-mature.webp" },
      ].map((c) => ({ ...c, count: view.fruits.find((f) => f.catalogId === c.id)?.quantity || 0 })),
      stages: (page.data.stages as { asset: string; label: string }[]).map((s, index) => ({
        ...s,
        done: !!current && current.progress / target >= index / 9,
      })),
    });
  } catch (error) {
    showError(error);
  } finally {
    page.setData({ loading: false });
  }
}

Page({
  async onShow() {
    await load(this);
  },
  data: {
    collection: [
      { asset: "/assets/orchard/apple-mature.webp", count: 0, name: "苹果" },
      { asset: "/assets/orchard/pear-mature.webp", count: 0, name: "梨" },
      { asset: "/assets/orchard/orange-mature.webp", count: 0, name: "橙子" },
    ],
    loading: true,
    ready: false,
    working: false,
    renaming: false,
    renameInput: "",
    memorialCard: null as null | {
      treeName: string;
      nickname: string;
      date: string;
      totalFruits: number;
      asset: string;
    },
    current: 0,
    navigation: buildNavigation("child", "orchard"),
    progress: 0,
    selecting: false,
    stages: [
      { asset: "/assets/orchard/apple-seed.webp", done: false, label: "种子" },
      { asset: "/assets/orchard/apple-sprout.webp", done: false, label: "发芽" },
      { asset: "/assets/orchard/apple-seedling.webp", done: false, label: "幼苗" },
      { asset: "/assets/orchard/apple-trunk.webp", done: false, label: "树干" },
      { asset: "/assets/orchard/apple-leaves.webp", done: false, label: "长叶" },
      { asset: "/assets/orchard/apple-bud.webp", done: false, label: "花苞" },
      { asset: "/assets/orchard/apple-blossom.webp", done: false, label: "开花" },
      { asset: "/assets/orchard/apple-fruit-small.webp", done: false, label: "幼果" },
      { asset: "/assets/orchard/apple-fruit-growing.webp", done: false, label: "长大" },
      { asset: "/assets/orchard/apple-mature.webp", done: false, label: "成熟" },
    ],
    target: 0,
  },
  async harvest() {
    if (!this.data.ready || this.data.working || !this.data.treeId || !this.data.mature) return;
    const harvestedName = String(this.data.treeName || "我的果树");
    const harvestedAsset = String(this.data.asset || "/assets/orchard/apple-mature.webp");
    const nickname = String(this.data.nickname || "小朋友");
    await controller.harvest(String(this.data.treeId));
    const result = controller.current();
    wx.showToast({ icon: result.status === "success" ? "success" : "none", title: result.notice });
    if (result.status === "success") {
      await load(this);
      const collection = (this.data.collection as { count: number }[]) || [];
      const totalFruits = collection.reduce((sum, item) => sum + (item.count || 0), 0);
      this.setData({
        memorialCard: {
          treeName: harvestedName,
          nickname,
          date: new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10),
          totalFruits,
          asset: harvestedAsset,
        },
      });
    }
  },
  closeMemorial() {
    this.setData({ memorialCard: null });
  },
  onShareAppMessage() {
    const card = this.data.memorialCard as { treeName: string; nickname: string } | null;
    if (card) {
      return {
        title: `${card.nickname}收获了「${card.treeName}」，快来成长果园看看吧！`,
        path: "/pages/bootstrap/index",
      };
    }
    return {
      title: "成长果园 · 每天一点成长",
      path: "/pages/bootstrap/index",
    };
  },
  navigateTab(event: { readonly detail: { readonly path?: string } }) {
    const path = event.detail.path;
    if (path !== undefined) replace(path);
  },
  openGroup() {
    navigate("/pages/child/group/index");
  },
  openRoles() {
    navigate("/pages/shared/role-switcher/index?from=child");
  },
  beginRename() {
    if (!this.data.treeId) return;
    this.setData({ renaming: true, renameInput: String(this.data.treeName || "") });
  },
  editRename(event: { readonly detail: { readonly value?: string } }) {
    this.setData({ renameInput: event.detail.value ?? "" });
  },
  cancelRename() {
    this.setData({ renaming: false, renameInput: "" });
  },
  async saveRename() {
    if (!this.data.ready || this.data.working || !this.data.treeId) return;
    const name = String(this.data.renameInput || "").trim();
    if (!name || name.length > 20) {
      wx.showToast({ icon: "none", title: "果树名字需为 1 至 20 个字" });
      return;
    }
    this.setData({ working: true });
    try {
      const childId = await selectedChild();
      await command("RENAME_TREE", { treeId: this.data.treeId, name }, { mode: "CHILD", childId });
      this.setData({ renaming: false, renameInput: "" });
      await load(this);
      wx.showToast({ icon: "success", title: "已更新果树名称" });
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
    }
  },
  async startNext(event: {
    readonly currentTarget: {
      readonly dataset: { readonly fruit?: string; readonly name?: string };
    };
  }) {
    if (!this.data.ready || this.data.working || !this.data.selecting) return;
    const fruitTypeId = event.currentTarget.dataset.fruit;
    const name = event.currentTarget.dataset.name;
    if (fruitTypeId === undefined || name === undefined) return;
    await controller.startTree(fruitTypeId, name);
    const result = controller.current();
    wx.showToast({ icon: result.status === "success" ? "success" : "none", title: result.notice });
    if (result.status === "success") await load(this);
  },
});
