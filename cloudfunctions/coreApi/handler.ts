import type { CoreApi, CoreAuthContext } from "../../src/application/core-api.js";

interface WxRuntimeContext {
  readonly OPENID?: string;
  readonly APPID?: string;
  readonly FROM_APPID?: string;
  readonly FROM_OPENID?: string;
}

interface CloudBaseTimerEvent {
  readonly Type?: string;
  readonly TriggerName?: string;
  readonly Time?: string;
}

type WxContextReader = () => WxRuntimeContext;
type CallerAppIdPolicy = (appId: string) => boolean;

const CLEANUP_TRIGGER_NAME = "cleanupExpiredMedia";
const SYSTEM_TIMER_OPEN_ID = "system:timer:cleanup-expired-media";

function isTimerEvent(
  trigger: string,
  event: unknown,
  runtime: WxRuntimeContext,
): event is CloudBaseTimerEvent {
  const hasClientIdentity = Boolean(
    runtime.OPENID?.trim() ||
      runtime.FROM_OPENID?.trim() ||
      runtime.APPID?.trim() ||
      runtime.FROM_APPID?.trim(),
  );
  if (hasClientIdentity) {
    return false;
  }
  if (typeof event !== "object" || event === null) return false;
  const candidate = event as CloudBaseTimerEvent;
  return candidate.Type === "Timer" && candidate.TriggerName === trigger;
}

export function createCloudFunctionHandler(
  api: CoreApi,
  getWxContext: WxContextReader,
  isPlatformOperator: (openId: string) => boolean = () => false,
  isAllowedCallerAppId: CallerAppIdPolicy = () => false,
  generateWeeklyReports?: (time: string) => Promise<void>,
): (event: unknown, context: unknown) => Promise<unknown> {
  return async (event, _context) => {
    const runtime = getWxContext();
    if (generateWeeklyReports && isTimerEvent("weeklyReportSnapshot", event, runtime)) {
      const scheduled = event.Time;
      if (!scheduled || !Number.isFinite(Date.parse(scheduled)))
        throw new Error("缺少定时触发时间");
      await generateWeeklyReports(new Date(scheduled).toISOString());
      return { ok: true };
    }
    if (isTimerEvent(CLEANUP_TRIGGER_NAME, event, runtime)) {
      const rawStamp =
        typeof event.Time === "string" && event.Time.trim() ? event.Time.trim() : `${Date.now()}`;
      const stamp = rawStamp.replace(/[^A-Za-z0-9-]/g, "-").slice(0, 64);
      const systemAuth: CoreAuthContext = {
        openId: SYSTEM_TIMER_OPEN_ID,
        isPlatformOperator: true,
      };
      await api.handle(
        {
          action: "BOOTSTRAP_ACCOUNT",
          requestId: `timer-bootstrap-${stamp}`,
          payload: {},
        },
        systemAuth,
      );
      return api.handle(
        {
          action: "DELETE_EXPIRED_MEDIA",
          requestId: `timer-cleanup-${stamp}`,
          actor: { mode: "PLATFORM" },
          payload: {},
        },
        systemAuth,
      );
    }
    const shared = runtime.FROM_APPID !== undefined || runtime.FROM_OPENID !== undefined;
    const callerAppId = (shared ? runtime.FROM_APPID : runtime.APPID) ?? "";
    const openId = (shared ? runtime.FROM_OPENID : runtime.OPENID) ?? "";
    if (!callerAppId || !openId || !isAllowedCallerAppId(callerAppId)) {
      return {
        ok: false,
        error: { code: "FORBIDDEN", message: "当前小程序无权调用此云函数" },
      };
    }
    const auth: CoreAuthContext = {
      openId,
      ...(event &&
      typeof event === "object" &&
      "action" in event &&
      ["RESET_PARENT_PIN", "CHANGE_PARENT_PIN"].includes(String(event.action))
        ? { callerAppId }
        : {}),
      ...(isPlatformOperator(openId) ? { isPlatformOperator: true } : {}),
    };
    return api.handle(event, auth);
  };
}
