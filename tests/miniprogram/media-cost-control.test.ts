import { afterEach, expect, it, vi } from "vitest";
import { createCloudFunctionHandler } from "../../cloudfunctions/coreApi/handler.js";
import { clearMediaUrlCache, loadMediaUrls } from "../../miniprogram/services/media-viewer.js";

afterEach(() => {
  clearMediaUrlCache();
});

it("counts expired media gracefully without throwing when fetching URLs", async () => {
  const fetchAsset = vi.fn(async (assetId: string) => {
    if (assetId === "expired-1") throw new Error("图片已过期");
    return { downloadUrl: "https://storage.example/valid.jpg" };
  });

  const result = await loadMediaUrls(["expired-1", "valid-1"], fetchAsset);
  expect(result).toEqual({
    urls: ["https://storage.example/valid.jpg"],
    audioUrls: [],
    expiredCount: 1,
  });
});

it("runs DELETE_EXPIRED_MEDIA for legitimate CloudBase timer trigger and rejects forged client timer events", async () => {
  const handle = vi.fn().mockResolvedValue({ ok: true, data: { deletedCount: 2 } });
  const timerHandler = createCloudFunctionHandler(
    { handle },
    () => ({}),
    () => false,
    () => false,
  );

  const timerResult = await timerHandler(
    { Type: "Timer", TriggerName: "cleanupExpiredMedia", Time: "2026-12-18T19:30:00Z" },
    {},
  );
  expect(timerResult).toEqual({ ok: true, data: { deletedCount: 2 } });
  expect(handle).toHaveBeenNthCalledWith(
    1,
    {
      action: "BOOTSTRAP_ACCOUNT",
      requestId: "timer-bootstrap-2026-12-18T19-30-00Z",
      payload: {},
    },
    { openId: "system:timer:cleanup-expired-media", isPlatformOperator: true },
  );
  expect(handle).toHaveBeenNthCalledWith(
    2,
    {
      action: "DELETE_EXPIRED_MEDIA",
      requestId: "timer-cleanup-2026-12-18T19-30-00Z",
      actor: { mode: "PLATFORM" },
      payload: {},
    },
    { openId: "system:timer:cleanup-expired-media", isPlatformOperator: true },
  );

  handle.mockClear();
  const forgedHandler = createCloudFunctionHandler(
    { handle },
    () => ({ APPID: "wx_untrusted", OPENID: "user-openid" }),
    () => false,
    () => false,
  );
  const forgedResult = await forgedHandler(
    { Type: "Timer", TriggerName: "cleanupExpiredMedia", Time: "2026-12-18T19:30:00Z" },
    {},
  );
  expect(forgedResult).toEqual({
    ok: false,
    error: { code: "FORBIDDEN", message: "当前小程序无权调用此云函数" },
  });
  expect(handle).not.toHaveBeenCalled();
});
