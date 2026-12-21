export type ParentReminderScene = "SUBMISSION_REVIEW" | "GROUP_TASK";

export interface ParentSubscriptionConfig {
  readonly SUBMISSION_REVIEW: string;
  readonly GROUP_TASK: string;
}

const PREF_KEY = "task_checkin_notification_preference";
const THROTTLE_PREFIX = "task_checkin_reminder_ts_";

export const PARENT_SUBSCRIBE_TEMPLATES: ParentSubscriptionConfig = {
  SUBMISSION_REVIEW: "",
  GROUP_TASK: "",
};

export async function requestParentSubscription(
  scenes: readonly ParentReminderScene[] = ["SUBMISSION_REVIEW", "GROUP_TASK"],
  templates: ParentSubscriptionConfig = PARENT_SUBSCRIBE_TEMPLATES,
): Promise<{
  readonly status: "ACCEPTED" | "REJECTED" | "UNCONFIGURED";
  readonly acceptedCount: number;
}> {
  const tmplIds = scenes.map((scene) => templates[scene]).filter((id) => id.trim().length > 0);
  if (tmplIds.length === 0) {
    if (typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
      wx.setStorageSync(PREF_KEY, true);
    }
    return { status: "UNCONFIGURED", acceptedCount: 0 };
  }
  if (typeof wx === "undefined" || typeof wx.requestSubscribeMessage !== "function") {
    return { status: "UNCONFIGURED", acceptedCount: 0 };
  }
  const result = await wx.requestSubscribeMessage({ tmplIds });
  const acceptedCount = tmplIds.filter((id) => result[id] === "accept").length;
  const accepted = acceptedCount > 0;
  wx.setStorageSync(PREF_KEY, accepted);
  return { status: accepted ? "ACCEPTED" : "REJECTED", acceptedCount };
}

export function shouldThrottleReminder(
  scopeKey: string,
  nowMs: number = Date.now(),
  windowMs = 2 * 3600000,
): boolean {
  if (typeof wx === "undefined" || typeof wx.getStorageSync !== "function") return false;
  const last = Number(wx.getStorageSync(`${THROTTLE_PREFIX}${scopeKey}`) || 0);
  if (last > 0 && nowMs - last < windowMs) return true;
  if (typeof wx.setStorageSync === "function") {
    wx.setStorageSync(`${THROTTLE_PREFIX}${scopeKey}`, nowMs);
  }
  return false;
}
