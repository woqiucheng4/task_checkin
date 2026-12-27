import type { TeacherWeeklyReport } from "../../../../src/domain/model.js";
import { command } from "../../../services/session-runtime.js";

function active(page: MiniPageInstance, lifecycle: number) {
  return page.data.pageVisible === true && page.data.lifecycle === lifecycle;
}

async function load(page: MiniPageInstance, lifecycle: number) {
  if (!active(page, lifecycle)) return;
  const request = Number(page.data.request || 0) + 1;
  const current = () => active(page, lifecycle) && page.data.request === request;
  page.setData({ request, loading: true, report: null, error: "" });
  try {
    const report = await command<TeacherWeeklyReport>("GET_TEACHER_WEEKLY_REPORT", {
      groupId: page.data.groupId,
      childId: page.data.childId,
      weekStart: page.data.weekStart,
    });
    if (current()) page.setData({ report });
  } catch (error) {
    if (current())
      page.setData({ error: error instanceof Error ? error.message : "周报加载失败，请重试" });
  } finally {
    if (current()) page.setData({ loading: false });
  }
}

Page({
  data: {
    lifecycle: 0,
    pageVisible: false,
    request: 0,
    groupId: "",
    childId: "",
    weekStart: "",
    report: null,
    loading: true,
    error: "",
  },
  onLoad(query: { groupId?: string; childId?: string; weekStart?: string }) {
    this.setData({
      groupId: query.groupId || "",
      childId: query.childId || "",
      weekStart: query.weekStart || "",
    });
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
    if (!this.data.loading) await load(this, Number(this.data.lifecycle));
  },
  back() {
    wx.navigateBack();
  },
});
