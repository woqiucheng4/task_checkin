import type { WeeklyReport } from "../../../../src/domain/model.js";
import { weeklyDetailView } from "../../../presentation/weekly-report.js";
import { childCommand, requireCurrentChild } from "../child-context.js";

function active(page: MiniPageInstance, lifecycle: number) {
  return page.data.pageVisible === true && page.data.lifecycle === lifecycle;
}

async function load(page: MiniPageInstance, lifecycle: number) {
  if (!active(page, lifecycle)) return;
  const request = Number(page.data.request || 0) + 1;
  const childId = String(page.data.selectedChildId || "");
  const current = () => active(page, lifecycle) && page.data.request === request;
  page.setData({
    request,
    loading: true,
    report: null,
    sourceRows: [],
    harvestRows: [],
    treeStartLabel: "",
    treeEndLabel: "",
    error: "",
  });
  try {
    await requireCurrentChild(childId);
    if (!current()) return;
    const report = await childCommand<WeeklyReport>(
      childId,
      "GET_WEEKLY_REPORT",
      {
        weekStart: page.data.weekStart,
      },
      current,
    );
    if (!current()) return;
    await requireCurrentChild(childId);
    if (current()) page.setData(weeklyDetailView(report));
  } catch (error) {
    if (current())
      page.setData({ error: error instanceof Error ? error.message : "周报加载失败，请重试" });
  } finally {
    if (current()) page.setData({ loading: false });
  }
}
Page({
  data: {
    selectedChildId: "",
    lifecycle: 0,
    pageVisible: false,
    weekStart: "",
    request: 0,
    report: null,
    loading: true,
    error: "",
    treeStartLabel: "",
    treeEndLabel: "",
    sourceRows: [],
    harvestRows: [],
  },
  onLoad(query: { childId?: string; weekStart?: string }) {
    this.setData({ selectedChildId: query.childId || "", weekStart: query.weekStart || "" });
  },
  async onShow() {
    const lifecycle = Number(this.data.lifecycle || 0) + 1;
    this.setData({ lifecycle, pageVisible: true });
    await load(this, lifecycle);
  },
  onHide() {
    this.setData({
      pageVisible: false,
      lifecycle: Number(this.data.lifecycle || 0) + 1,
      request: Number(this.data.request || 0) + 1,
    });
  },
  async retry() {
    await load(this, Number(this.data.lifecycle));
  },
  back() {
    wx.navigateBack();
  },
});
