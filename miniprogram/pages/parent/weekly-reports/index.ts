import type { WeeklyReportPage } from "../../../../src/application/weekly-report-service.js";
import type { WeeklyReport } from "../../../../src/domain/model.js";
import { navigate } from "../../../services/page-runtime.js";
import { selectedChild } from "../../../services/session-runtime.js";
import { childCommand, requireCurrentChild } from "../child-context.js";

function active(page: MiniPageInstance, lifecycle: number) {
  return page.data.pageVisible === true && page.data.lifecycle === lifecycle;
}

async function load(page: MiniPageInstance, lifecycle: number, more = false) {
  if (!active(page, lifecycle)) return;
  const request = Number(page.data.request || 0) + 1;
  const childId = String(page.data.selectedChildId || "");
  const current = () => active(page, lifecycle) && page.data.request === request;
  page.setData({
    request,
    loading: true,
    error: "",
    ...(more ? {} : { reports: [], empty: false, hasMore: false }),
  });
  try {
    await requireCurrentChild(childId);
    if (!current()) return;
    const view = await childCommand<WeeklyReportPage>(
      childId,
      "GET_WEEKLY_REPORTS",
      more ? { beforeWeek: page.data.nextBefore } : {},
      current,
    );
    if (!current()) return;
    await requireCurrentChild(childId);
    if (!current()) return;
    const reports = more
      ? [...(page.data.reports as WeeklyReport[]), ...view.reports]
      : view.reports;
    page.setData({
      reports,
      empty: reports.length === 0,
      hasMore: view.hasMore,
      nextBefore: view.nextBefore ?? "",
    });
  } catch (error) {
    if (current())
      page.setData({
        reports: [],
        empty: false,
        hasMore: false,
        error: error instanceof Error ? error.message : "周报加载失败，请重试",
      });
  } finally {
    if (current()) page.setData({ loading: false });
  }
}

async function initialize(page: MiniPageInstance, lifecycle: number) {
  if (!active(page, lifecycle)) return;
  page.setData({ loading: true, error: "", reports: [], empty: false, hasMore: false });
  try {
    if (!page.data.selectedChildId) {
      const childId = await selectedChild();
      if (!active(page, lifecycle)) return;
      page.setData({ selectedChildId: childId });
    }
    await load(page, lifecycle);
  } catch (error) {
    if (!active(page, lifecycle)) return;
    page.setData({ loading: false, error: error instanceof Error ? error.message : "请选择孩子" });
  }
}

Page({
  data: {
    selectedChildId: "",
    lifecycle: 0,
    pageVisible: false,
    request: 0,
    reports: [],
    loading: true,
    empty: false,
    error: "",
    hasMore: false,
    nextBefore: "",
  },
  onLoad(query: { childId?: string }) {
    this.setData({ selectedChildId: query.childId || "" });
  },
  async onShow() {
    const lifecycle = Number(this.data.lifecycle || 0) + 1;
    this.setData({ lifecycle, pageVisible: true });
    await initialize(this, lifecycle);
  },
  onHide() {
    this.setData({
      pageVisible: false,
      lifecycle: Number(this.data.lifecycle || 0) + 1,
      request: Number(this.data.request || 0) + 1,
    });
  },
  async retry() {
    if (!this.data.loading) await initialize(this, Number(this.data.lifecycle));
  },
  async loadMore() {
    if (!this.data.loading && this.data.hasMore)
      await load(this, Number(this.data.lifecycle), true);
  },
  back() {
    wx.navigateBack();
  },
  openReport(event: { currentTarget: { dataset: { week?: string } } }) {
    if (!event.currentTarget.dataset.week || this.data.loading) return;
    navigate(
      `/pages/parent/weekly-detail/index?childId=${encodeURIComponent(String(this.data.selectedChildId))}&weekStart=${encodeURIComponent(event.currentTarget.dataset.week)}`,
    );
  },
});
