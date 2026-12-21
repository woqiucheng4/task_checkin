import type { PresentationTaskItemView } from "../../src/application/presentation-models.js";

export type CalendarDayStatus = "completed" | "excused" | "pending" | "none";

export interface CalendarDayCell {
  readonly date: string;
  readonly day: number;
  readonly status: CalendarDayStatus;
  readonly isToday: boolean;
}

export interface GrowthSummaryView {
  readonly monthLabel: string;
  readonly completedDaysInMonth: number;
  readonly streakDays: number;
  readonly streakText: string;
  readonly weeklyCompletedTasks: number;
  readonly weeklyExcusedTasks: number;
  readonly weeklyHeadline: string;
  readonly days: readonly CalendarDayCell[];
}

function itemDate(item: PresentationTaskItemView): string {
  const raw = item.startsAt || item.dueAt || "";
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    const ts = Date.parse(raw);
    if (!Number.isNaN(ts)) {
      return new Date(ts + 8 * 3600000).toISOString().slice(0, 10);
    }
    return raw.slice(0, 10);
  }
  return "";
}

function shiftDate(date: string, deltaDays: number): string {
  const base = Date.parse(`${date}T00:00:00.000Z`);
  return new Date(base + deltaDays * 86400000).toISOString().slice(0, 10);
}

function isCompleted(item: PresentationTaskItemView): boolean {
  return item.taskState === "SUBMITTED" || item.rewardState === "GRANTED";
}

function classifyDay(items: readonly PresentationTaskItemView[]): CalendarDayStatus {
  if (items.length === 0) return "none";
  if (items.some(isCompleted)) return "completed";
  if (items.every((item) => item.taskState === "EXCUSED" || item.taskState === "CANCELLED")) {
    return "excused";
  }
  return "pending";
}

export function buildGrowthSummary(
  items: readonly PresentationTaskItemView[],
  todayDate: string,
): GrowthSummaryView {
  const byDate = new Map<string, PresentationTaskItemView[]>();
  for (const item of items) {
    const d = itemDate(item);
    if (!d) continue;
    const list = byDate.get(d);
    if (list) list.push(item);
    else byDate.set(d, [item]);
  }

  // Monthly calendar cells (1..daysInMonth)
  const year = Number(todayDate.slice(0, 4));
  const month = Number(todayDate.slice(5, 7));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const days: CalendarDayCell[] = [];
  let completedDaysInMonth = 0;
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const status = classifyDay(byDate.get(date) ?? []);
    if (status === "completed") completedDaysInMonth += 1;
    days.push({ date, day, status, isToday: date === todayDate });
  }

  // Forgiving streak: excused days and no-task days do NOT break the streak.
  let streakDays = 0;
  for (let offset = 0; offset < 60; offset += 1) {
    const date = shiftDate(todayDate, -offset);
    const status = classifyDay(byDate.get(date) ?? []);
    if (status === "completed") {
      streakDays += 1;
      continue;
    }
    if (status === "excused" || status === "none") {
      continue;
    }
    // Today still pending doesn't break yesterday's streak; past pending day stops streak.
    if (offset === 0) continue;
    break;
  }

  // Last 7 days summary (today - 6 .. today)
  let weeklyCompletedTasks = 0;
  let weeklyExcusedTasks = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    const date = shiftDate(todayDate, -offset);
    for (const item of byDate.get(date) ?? []) {
      if (isCompleted(item)) weeklyCompletedTasks += 1;
      else if (item.taskState === "EXCUSED") weeklyExcusedTasks += 1;
    }
  }

  const streakText = streakDays > 0 ? `已持续成长 ${streakDays} 天` : "重新出发，第 1 天";
  const weeklyHeadline =
    weeklyCompletedTasks > 0
      ? `近 7 天完成 ${weeklyCompletedTasks} 项任务${weeklyExcusedTasks > 0 ? `（请假免除 ${weeklyExcusedTasks} 项，不中断成长）` : ""}`
      : "本周刚刚开始，完成第一项任务就能点亮小树";

  return {
    monthLabel: `${year} 年 ${month} 月`,
    completedDaysInMonth,
    streakDays,
    streakText,
    weeklyCompletedTasks,
    weeklyExcusedTasks,
    weeklyHeadline,
    days,
  };
}
