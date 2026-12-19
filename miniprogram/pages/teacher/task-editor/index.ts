import { command, today, showError } from "../../../services/session-runtime.js";
import { selectedTeacherGroup } from "../../../services/teacher-runtime.js";
import type { PresentationService } from "../../../../src/application/presentation-service.js";
type Template = Awaited<ReturnType<PresentationService["groupTaskTemplates"]>>[number];
const categories = [
  { value: "LIFE", label: "生活" },
  { value: "LANGUAGE", label: "语文" },
  { value: "MATHEMATICS", label: "数学" },
  { value: "ENGLISH", label: "英语" },
  { value: "SCIENCE", label: "科学" },
  { value: "ART", label: "艺术" },
  { value: "SPORT", label: "运动" },
  { value: "OTHER", label: "其他" },
];
const WEEKDAYS = [
  { value: 1, label: "一" },
  { value: 2, label: "二" },
  { value: 3, label: "三" },
  { value: 4, label: "四" },
  { value: 5, label: "五" },
  { value: 6, label: "六" },
  { value: 7, label: "日" },
];

function isoWeekday(date: string): number {
  const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

function buildSchedule(kind: string, date: string, weekdays: readonly number[]) {
  if (kind === "DAILY") return { kind: "DAILY" as const, startDate: date };
  if (kind === "WEEKLY") {
    const selected = weekdays.length > 0 ? [...weekdays].sort((a, b) => a - b) : [isoWeekday(date)];
    return { kind: "WEEKLY" as const, startDate: date, weekdays: selected };
  }
  return { kind: "ONCE" as const, date };
}

Page({
  data: {
    mode: "MANUAL",
    categories,
    category: "LANGUAGE",
    categoryIndex: 1,
    templates: [],
    templatesLoading: false,
    templatesError: "",
    selectedTemplate: "",
    estimatedMinutes: 15,
    importance: "REQUIRED",
    allowLateSubmission: true,
    requireReview: true,
    title: "",
    description: "",
    groupName: "",
    date: today(),
    time: "23:59",
    scheduleKind: "ONCE",
    weekdays: [isoWeekday(today())],
    weekdayOptions: WEEKDAYS.map((day) => ({ ...day, active: day.value === isoWeekday(today()) })),
    submissionMode: "CONFIRM",
    working: false,
  },
  async onLoad() {
    try {
      const group = await selectedTeacherGroup();
      this.setData({ groupName: group.name, date: today() });
    } catch (error) {
      showError(error);
    }
  },
  async chooseMode(event: { currentTarget: { dataset: { mode?: string } } }) {
    const mode = event.currentTarget.dataset.mode;
    if (!mode || !["MANUAL", "TEMPLATE", "OCR"].includes(mode)) return;
    this.setData({ mode });
    if (mode !== "TEMPLATE") return;
    this.setData({ templatesLoading: true, templatesError: "", templates: [] });
    try {
      const group = await selectedTeacherGroup();
      const templates = await command<Template[]>("GET_GROUP_TASK_TEMPLATES", {
        groupId: group.id,
      });
      this.setData({ templates });
    } catch (error) {
      this.setData({
        templatesError: error instanceof Error ? error.message : "模板加载失败，请重试",
      });
    } finally {
      this.setData({ templatesLoading: false });
    }
  },
  useTemplate(event: { currentTarget: { dataset: { id?: string } } }) {
    const template = (this.data.templates as Template[]).find(
      (item) => item.id === event.currentTarget.dataset.id,
    );
    if (!template) return;
    this.setData({
      selectedTemplate: template.id,
      title: template.title,
      description: template.description,
      category: template.category,
      categoryIndex: categories.findIndex((item) => item.value === template.category),
      estimatedMinutes: template.estimatedMinutes,
      importance: template.importance,
      submissionMode: template.submissionMode,
      allowLateSubmission: template.allowLateSubmission,
      requireReview: template.requiresAcademicReview,
    });
  },
  editCategory(event: { detail: { value: string } }) {
    const index = Number(event.detail.value);
    const category = categories[index];
    if (category) this.setData({ categoryIndex: index, category: category.value });
  },
  editTitle(event: { detail: { value?: string } }) {
    this.setData({ title: event.detail.value || "" });
  },
  editDescription(event: { detail: { value?: string } }) {
    this.setData({ description: event.detail.value || "" });
  },
  editDate(event: { detail: { value: string } }) {
    this.setData({ date: event.detail.value });
  },
  editTime(event: { detail: { value: string } }) {
    this.setData({ time: event.detail.value });
  },
  editSubmissionMode(event: { detail: { value: string } }) {
    this.setData({ submissionMode: event.detail.value });
  },
  editReview(event: { detail: { value: boolean } }) {
    this.setData({ requireReview: event.detail.value });
  },
  chooseScheduleKind(event: { currentTarget: { dataset: { kind?: string } } }) {
    const kind = event.currentTarget.dataset.kind;
    if (kind === "ONCE" || kind === "DAILY" || kind === "WEEKLY") {
      this.setData({ scheduleKind: kind });
    }
  },
  toggleWeekday(event: { currentTarget: { dataset: { day?: number | string } } }) {
    const day = Number(event.currentTarget.dataset.day);
    if (!Number.isInteger(day) || day < 1 || day > 7) return;
    const current = (this.data.weekdays as number[]) || [];
    const next = current.includes(day)
      ? current.length > 1
        ? current.filter((item) => item !== day)
        : current
      : [...current, day].sort((a, b) => a - b);
    this.setData({
      weekdays: next,
      weekdayOptions: WEEKDAYS.map((item) => ({ ...item, active: next.includes(item.value) })),
    });
  },
  recognizePhoto() {
    wx.showToast({ icon: "none", title: "识别服务尚未配置，请手动填写" });
  },
  async publish() {
    if (this.data.working) return;
    const title = String(this.data.title || "").trim();
    if (!title) {
      wx.showToast({ icon: "none", title: "请填写任务名称" });
      return;
    }
    this.setData({ working: true });
    try {
      const group = await selectedTeacherGroup();
      const date = String(this.data.date);
      const schedule = buildSchedule(
        String(this.data.scheduleKind || "ONCE"),
        date,
        (this.data.weekdays as number[]) || [],
      );
      await command("PUBLISH_GROUP_TASK", {
        allowLateSubmission: this.data.allowLateSubmission === true,
        category: this.data.category,
        description: String(this.data.description || ""),
        dueAt: new Date(`${date}T${this.data.time}:00+08:00`).toISOString(),
        estimatedMinutes: this.data.estimatedMinutes,
        groupId: group.id,
        importance: this.data.importance,
        occurrenceDate: date,
        requiresAcademicReview: this.data.requireReview === true,
        schedule,
        startsAt: new Date(`${date}T00:00:00+08:00`).toISOString(),
        submissionMode: this.data.submissionMode,
        title,
      });
      wx.showToast({ icon: "success", title: "任务已发布" });
      wx.navigateBack();
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
    }
  },
});
