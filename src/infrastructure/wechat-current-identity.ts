import type { CurrentWechatIdentity } from "../application/parent-pin-service.js";
import { DomainError } from "../shared/errors.js";

type IdentityRequest = (
  input: URL,
  init?: { signal?: AbortSignal },
) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

function resolveRequest(request?: IdentityRequest): IdentityRequest {
  if (request) return request;
  const runtimeFetch = globalThis.fetch;
  if (typeof runtimeFetch !== "function") {
    throw new DomainError("UNAUTHORIZED", "当前微信账号确认失败，请重新确认后再试");
  }
  return (input, init) => runtimeFetch(input, init);
}

function abortAfter(ms: number): AbortSignal {
  const timeout = AbortSignal.timeout;
  if (typeof timeout === "function") return timeout.call(AbortSignal, ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

/** Consumer mini-program credentials, never the shared resource provider AppID. */
export function createWechatCurrentIdentity(
  env: Readonly<Record<string, string | undefined>>,
  request?: IdentityRequest,
): CurrentWechatIdentity {
  return {
    async confirm(code, callerAppId, openId) {
      const appId = env.TASK_CHECKIN_PIN_CLIENT_APP_ID;
      const secret = env.TASK_CHECKIN_PIN_CLIENT_APP_SECRET;
      if (!appId || !secret)
        throw new DomainError("IDENTITY_NOT_CONFIGURED", "当前微信身份确认尚未配置，请联系管理员");
      if (callerAppId !== appId) throw new DomainError("FORBIDDEN", "微信确认与当前小程序不匹配");
      const url = new URL("https://api.weixin.qq.com/sns/jscode2session");
      url.search = new URLSearchParams({
        appid: appId,
        secret,
        js_code: code,
        grant_type: "authorization_code",
      }).toString();
      try {
        const response = await resolveRequest(request)(url, { signal: abortAfter(10_000) });
        const result = (await response.json()) as { openid?: unknown; errcode?: unknown };
        if (!response.ok || result.errcode || result.openid !== openId) throw new Error("mismatch");
      } catch {
        // Never propagate the URL, platform body or session_key into logs/errors.
        throw new DomainError("UNAUTHORIZED", "当前微信账号确认失败，请重新确认后再试");
      }
    },
  };
}
