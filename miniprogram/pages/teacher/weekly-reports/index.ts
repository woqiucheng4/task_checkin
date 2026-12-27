import type { TeacherWeeklyReportPage } from "../../../../src/application/weekly-report-service.js";
import type { TeacherWeeklyReport } from "../../../../src/domain/model.js";
import { navigate } from "../../../services/page-runtime.js";
import { command } from "../../../services/session-runtime.js";
import { selectedTeacherGroup, teacherGroups } from "../../../services/teacher-runtime.js";

function active(page: MiniPageInstance, lifecycle: number) {
  return page.data.pageVisible === true && page.data.lifecycle === lifecycle;
}

async function loadReports(page: MiniPageInstance, lifecycle: number, more = false) {
  if (!active(page, lifecycle)) return;
  const groupId = String(page.data.groupId || "");
  if (!groupId) return;
  const request = Number(page.data.request || 0) + 1;
  const current = () => active(page, lifecycle) && page.data.request === request;
  page.setData({
    request,
    loading: true,
    error: "",
    ...(more ? {} : { reports: [], empty: false, hasMore: false }),
  });
  try {
    const view = await command<TeacherWeeklyReportPage>("GET_TEACHER_WEEKLY_REPORTS", {
      groupId,
      ...(more ? { beforeWeek: page.data.nextBefore } : {}),
    });
    if (!current()) return;
    const reports = more
      ? [...(page.data.reports as TeacherWeeklyReport[]), ...view.reports]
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
    const [groups, selected] = await Promise.all([
      teacherGroups(),
      selectedTeacherGroup().catch(() => undefined),
    ]);
    if (!active(page, lifecycle)) return;
    const group = groups.find((item) => item.id === page.data.groupId) ?? selected ?? groups[0];
    page.setData({ groups, groupId: group?.id || "", groupName: group?.name || "" });
    if (!group) {
      page.setData({ reports: [], empty: true, hasMore: false, loading: false });
      return;
    }
    await loadReports(page, lifecycle);
  } catch (error) {
    if (active(page, lifecycle))
      page.setData({
        loading: false,
        error: error instanceof Error ? error.message : "周报加载失败，请重试",
      });
  }
}

Page({
  data: {
    lifecycle: 0,
    pageVisible: false,
    request: 0,
    groups: [],
    groupId: "",
    groupName: "",
    reports: [],
    loading: true,
    empty: false,
    error: "",
    hasMore: false,
    nextBefore: "",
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
  async chooseGroup(event: { currentTarget: { dataset: { id?: string } } }) {
    const groupId = String(event.currentTarget.dataset.id || "");
    if (!groupId || this.data.loading || groupId === this.data.groupId) return;
    // Browsing a report must not change the target of the next group publication.
    this.setData({ groupId, reports: [], empty: false });
    await loadReports(this, Number(this.data.lifecycle));
  },
  async loadMore() {
    if (!this.data.loading && this.data.hasMore)
      await loadReports(this, Number(this.data.lifecycle), true);
  },
  back() {
    wx.navigateBack();
  },
  openReport(event: { currentTarget: { dataset: { week?: string; child?: string } } }) {
    const weekStart = String(event.currentTarget.dataset.week || "");
    const childId = String(event.currentTarget.dataset.child || "");
    if (!weekStart || !childId || this.data.loading) return;
    navigate(
      `/pages/teacher/weekly-detail/index?groupId=${encodeURIComponent(String(this.data.groupId))}&childId=${encodeURIComponent(childId)}&weekStart=${encodeURIComponent(weekStart)}`,
    );
  },
});
