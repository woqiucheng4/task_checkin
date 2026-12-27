import { loadParentTabData } from "../../../services/parent-tab-data-cache.js";
import type { OrchardView } from "../../../../src/application/orchard-service.js";
import { buildNavigation, treeAsset } from "../../../presentation/page-models.js";
import { dashboard, showError } from "../../../services/session-runtime.js";
import {
  childCommand,
  childSelection,
  guardedNavigate,
  openSelection,
  requireCurrentChild,
} from "../child-context.js";

async function load(page: MiniPageInstance) {
  page.setData({
    loading: true,
    ready: false,
    selectionRequired: true,
    selectedChildId: "",
    error: "",
    current: 0,
    growthCards: [],
    rewardActivities: [],
    fruits: [],
    treeId: "",
    mature: false,
  });
  try {
    const home = await dashboard("orchard");
    page.setData(childSelection(home));
    if (home.selectionRequired) return;
    const orchard = await loadParentTabData(home.selectedChild.id, "orchard", () =>
      childCommand<OrchardView>(home.selectedChild.id, "GET_CHILD_ORCHARD"),
    );
    await requireCurrentChild(home.selectedChild.id);
    const current = orchard.currentTree?.progress || 0;
    const target =
      orchard.currentTree?.status === "MATURE"
        ? Math.max(1, current)
        : home.currentTree?.threshold || 30;
    page.setData({
      ready: true,
      child: home.selectedChild.nickname,
      current,
      target,
      treeId: orchard.currentTree?.id || "",
      mature: orchard.currentTree?.status === "MATURE",
      remaining: Math.max(0, target - current),
      progressPercent: Math.min(100, (current / target) * 100),
      treeName:
        orchard.currentTree?.name ||
        home.currentTree?.name ||
        (orchard.currentTree ? "孩子的果树" : "为孩子种下第一棵树"),
      treeTitle: home.selectedChild.nickname ? `${home.selectedChild.nickname}的小树` : "我的小树",
      lifetimeSunlight: orchard.lifetimeSunlight,
      growthCards: orchard.growthCards.map((card) => ({
        ...card,
        date: card.harvestedAt.slice(0, 10),
      })),
      rewardActivities: (orchard.rewardActivities ?? []).map((item) => ({
        ...item,
        date: new Date(Date.parse(item.occurredAt) + 8 * 3600000).toISOString().slice(5, 10),
      })),
      fruits: orchard.fruits.map((fruit) => ({
        ...fruit,
        name:
          fruit.catalogId === "ordinary-pear"
            ? "青梨"
            : fruit.catalogId === "rare-orange"
              ? "星光橙"
              : fruit.catalogId === "starter-apple"
                ? "苹果"
                : "果实",
        available: Math.max(0, fruit.quantity - fruit.reservedQuantity),
      })),
      asset: treeAsset(
        orchard.currentTree?.status,
        orchard.currentTree?.stage || home.currentTree?.stage,
        orchard.currentTree?.catalogId,
        orchard.currentTree?.name || home.currentTree?.name,
      ),
    });
  } catch (error) {
    page.setData({ error: error instanceof Error ? error.message : "加载失败" });
    showError(error);
  } finally {
    page.setData({ loading: false });
  }
}

Page({
  data: {
    child: "",
    selectedChildId: "",
    selectedName: "",
    children: [],
    selectionRequired: true,
    selectionMessage: "请选择要操作的孩子",
    selectionAction: "选择孩子",
    navigation: buildNavigation("parent", "orchard"),
    current: 0,
    target: 30,
    remaining: 30,
    progressPercent: 0,
    treeName: "尚未种树",
    treeTitle: "我的小树",
    treeId: "",
    mature: false,
    ready: false,
    working: false,
    memorialCard: null as null | {
      treeName: string;
      nickname: string;
      date: string;
      totalFruits: number;
      asset: string;
    },
    lifetimeSunlight: 0,
    growthCards: [],
    rewardActivities: [],
    fruits: [],
    catalogs: [
      { id: "starter-apple", name: "苹果树" },
      { id: "ordinary-pear", name: "梨树" },
      { id: "rare-orange", name: "橙子树" },
    ],
    asset: "/assets/orchard/apple-seed.webp",
    loading: true,
    error: "",
  },
  async onShow() {
    await load(this);
  },
  openSelection() {
    openSelection(this);
  },
  navigateTab(event: { detail: { path?: string } }) {
    if (event.detail.path) guardedNavigate(this, event.detail.path, true);
  },
  async harvest() {
    if (!this.data.ready || this.data.working || !this.data.treeId || !this.data.mature) return;
    const harvestedName = String(this.data.treeName || "孩子的果树");
    const harvestedAsset = String(this.data.asset || "/assets/orchard/apple-mature.webp");
    const nickname = String(this.data.child || this.data.selectedName || "孩子");
    this.setData({ working: true });
    try {
      await childCommand(String(this.data.selectedChildId), "HARVEST_TREE", {
        treeId: this.data.treeId,
      });
      wx.showToast({ icon: "success", title: "已为孩子采摘果实" });
      await load(this);
      const fruits = (this.data.fruits as { quantity?: number }[]) || [];
      const totalFruits = fruits.reduce((sum, item) => sum + (item.quantity || 0), 0);
      this.setData({
        memorialCard: {
          treeName: harvestedName,
          nickname,
          date: new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10),
          totalFruits,
          asset: harvestedAsset,
        },
      });
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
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
  async startNext(event: { currentTarget: { dataset: { catalogId?: string } } }) {
    const catalogId = event.currentTarget.dataset.catalogId;
    if (
      !this.data.ready ||
      this.data.working ||
      this.data.treeId ||
      !catalogId ||
      !(this.data.catalogs as { id: string }[]).some((item) => item.id === catalogId)
    )
      return;
    this.setData({ working: true });
    try {
      await childCommand(String(this.data.selectedChildId), "START_TREE", { catalogId });
      await load(this);
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
    }
  },
});
