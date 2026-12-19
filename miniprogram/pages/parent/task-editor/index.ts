import { HABIT_PACKS } from "../../../presentation/habit-packs.js";
import { coreApiClient } from "../../../services/page-runtime.js";
import {
  selectedChild,
  selectedFamily,
  showError,
  today,
} from "../../../services/session-runtime.js";

const CATEGORIES = [
  { value: "LIFE", label: "生活" },
  { value: "LANGUAGE", label: "语文" },
  { value: "MATHEMATICS", label: "数学" },
  { value: "ENGLISH", label: "英语" },
  { value: "SCIENCE", label: "科学" },
  { value: "ART", label: "艺术" },
  { value: "SPORT", label: "运动" },
  { value: "OTHER", label: "其他" },
];

const IMPORTANCES = [
  { value: "REQUIRED", label: "必做任务" },
  { value: "FOCUS", label: "重点任务" },
  { value: "CHALLENGE", label: "挑战任务" },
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
    categories: CATEGORIES,
    category: "LIFE",
    categoryIndex: 0,
    description: "",
    draftId: "",
    dueAt: `${today()} 23:59`,
    date: today(),
    time: "23:59",
    importances: IMPORTANCES,
    importance: "REQUIRED",
    scheduleKind: "ONCE",
    weekdays: [isoWeekday(today())],
    weekdayOptions: WEEKDAYS.map((day) => ({ ...day, active: day.value === isoWeekday(today()) })),
    publishing: false,
    applyingPack: false,
    habitPacks: HABIT_PACKS,
    mode: "MANUAL",
    submissionMode: "CONFIRM",
    title: "",
    uploaded: false,
  },
  chooseMode(event: { readonly currentTarget: { readonly dataset: { readonly mode?: string } } }) {
    const mode = event.currentTarget.dataset.mode;
    if (mode !== undefined) this.setData({ mode });
  },
  editTitle(event: { readonly detail: { readonly value?: string } }) {
    this.setData({ title: event.detail.value ?? "" });
  },
  editDescription(event: { readonly detail: { readonly value?: string } }) {
    this.setData({ description: event.detail.value ?? "" });
  },
  editCategory(event: { readonly detail: { readonly value: string } }) {
    const index = Number(event.detail.value);
    const category = CATEGORIES[index];
    if (category) this.setData({ categoryIndex: index, category: category.value });
  },
  chooseImportance(event: {
    readonly currentTarget: { readonly dataset: { readonly value?: string } };
  }) {
    const value = event.currentTarget.dataset.value;
    if (value === "REQUIRED" || value === "FOCUS" || value === "CHALLENGE") {
      this.setData({ importance: value });
    }
  },
  chooseScheduleKind(event: {
    readonly currentTarget: { readonly dataset: { readonly kind?: string } };
  }) {
    const kind = event.currentTarget.dataset.kind;
    if (kind === "ONCE" || kind === "DAILY" || kind === "WEEKLY") {
      this.setData({ scheduleKind: kind });
    }
  },
  toggleWeekday(event: {
    readonly currentTarget: { readonly dataset: { readonly day?: number | string } };
  }) {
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
  editDate(event: { detail: { value: string } }) {
    this.setData({ date: event.detail.value, dueAt: `${event.detail.value} ${this.data.time}` });
  },
  editTime(event: { detail: { value: string } }) {
    this.setData({ time: event.detail.value, dueAt: `${this.data.date} ${event.detail.value}` });
  },
  editSubmissionMode(event: { detail: { value: string } }) {
    this.setData({ submissionMode: event.detail.value });
  },
  useTemplate(event: {
    readonly currentTarget: { readonly dataset: { readonly title?: string } };
  }) {
    this.setData({ mode: "MANUAL", title: event.currentTarget.dataset.title ?? "" });
  },
  async applyHabitPack(event: {
    readonly currentTarget: { readonly dataset: { readonly id?: string } };
  }) {
    if (this.data.applyingPack || this.data.publishing) return;
    const pack = HABIT_PACKS.find((item) => item.id === event.currentTarget.dataset.id);
    if (!pack) return;
    this.setData({ applyingPack: true });
    try {
      const family = await selectedFamily();
      const childId = await selectedChild();
      const date = String(this.data.date || today());
      let created = 0;
      for (const task of pack.tasks) {
        const result = await coreApiClient.execute("PUBLISH_FAMILY_TASK", {
          allowLateSubmission: true,
          category: task.category,
          childIds: [childId],
          description: task.description,
          dueAt: new Date(`${date}T23:59:00+08:00`).toISOString(),
          estimatedMinutes: task.estimatedMinutes,
          familyId: family.id,
          importance: task.importance,
          occurrenceDate: date,
          requiresAcademicReview: false,
          schedule: { kind: "DAILY", startDate: date },
          startsAt: new Date(`${date}T00:00:00+08:00`).toISOString(),
          submissionMode: "CONFIRM",
          title: task.title,
        });
        if (result.ok) created += 1;
      }
      wx.showToast({
        icon: created > 0 ? "success" : "none",
        title: created > 0 ? `已启用 ${created} 项每日习惯` : "启用失败，请重试",
      });
      if (created > 0) wx.navigateBack();
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ applyingPack: false });
    }
  },
  async recognizePhoto() {
    const selected = await wx.chooseMedia({
      count: 1,
      mediaType: ["image"],
      sourceType: ["album", "camera"],
    });
    if (selected.tempFiles[0] === undefined) return;
    wx.showToast({ icon: "none", title: "识别服务连接中，请先手动填写" });
  },
  async publish() {
    if (this.data.publishing) return;
    if (String(this.data.title ?? "").trim().length === 0) {
      wx.showToast({ icon: "none", title: "请填写任务名称" });
      return;
    }
    this.setData({ publishing: true });
    try {
      const family = await selectedFamily();
      const date = String(this.data.date);
      const dueAt = new Date(`${date}T${this.data.time}:00+08:00`).toISOString();
      const schedule = buildSchedule(
        String(this.data.scheduleKind || "ONCE"),
        date,
        (this.data.weekdays as number[]) || [],
      );
      const result = await coreApiClient.execute("PUBLISH_FAMILY_TASK", {
        allowLateSubmission: true,
        category: this.data.category,
        childIds: [await selectedChild()],
        ...(String(this.data.description || "").trim()
          ? { description: String(this.data.description).trim() }
          : {}),
        dueAt,
        estimatedMinutes: 15,
        familyId: family.id,
        importance: this.data.importance,
        occurrenceDate: date,
        requiresAcademicReview: false,
        schedule,
        startsAt: new Date(`${date}T00:00:00+08:00`).toISOString(),
        submissionMode: this.data.submissionMode,
        title: this.data.title,
      });
      wx.showToast({
        icon: result.ok ? "success" : "none",
        title: result.ok ? "任务已发布" : result.error.message,
      });
      if (result.ok) wx.navigateBack();
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ publishing: false });
    }
  },
});
