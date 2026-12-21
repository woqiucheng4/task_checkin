import { afterEach, expect, it, vi } from "vitest";
import { resolveMediaQuotaPolicy } from "../../src/domain/entitlements.js";
import { assertValidMediaInput } from "../../src/domain/media.js";
import { createHarness } from "../helpers/harness.js";
import { createCoreApi } from "../../src/application/core-api.js";
import { FakeMediaStorage } from "../helpers/media-fakes.js";
import {
  requestParentSubscription,
  shouldThrottleReminder,
} from "../../miniprogram/services/subscription.js";
import { uploadAudioEvidence } from "../../miniprogram/services/upload-evidence.js";
import { clearMediaUrlCache, loadMediaUrls } from "../../miniprogram/services/media-viewer.js";

afterEach(() => {
  vi.unstubAllGlobals();
  clearMediaUrlCache();
});

it("supports end-to-end family guardian invitation without mixing group invitations", async () => {
  const harness = createHarness();
  const api = createCoreApi({
    clock: harness.clock,
    ids: harness.ids,
    repository: harness.repository,
    mediaStorage: new FakeMediaStorage(),
  });
  const mom = { openId: "openid-mom" };
  const dad = { openId: "openid-dad" };
  const accountActor = { mode: "ACCOUNT" as const };

  const req = (n: number) => `roadmap-test-request-${String(n).padStart(4, "0")}`;

  await api.handle(
    { action: "BOOTSTRAP_ACCOUNT", requestId: req(1), actor: accountActor, payload: {} },
    mom,
  );
  await api.handle(
    { action: "BOOTSTRAP_ACCOUNT", requestId: req(2), actor: accountActor, payload: {} },
    dad,
  );

  const famRes = await api.handle(
    {
      action: "CREATE_FAMILY",
      requestId: req(3),
      actor: accountActor,
      payload: { name: "向阳之家" },
    },
    mom,
  );
  expect(famRes.ok).toBe(true);
  const familyId = (famRes.ok ? (famRes.data as { id: string }).id : "") || "";

  await api.handle(
    {
      action: "ADD_CHILD",
      requestId: req(4),
      actor: accountActor,
      payload: { familyId, nickname: "小禾", grade: 2 },
    },
    mom,
  );

  const inviteRes = await api.handle(
    {
      action: "CREATE_FAMILY_INVITATION",
      requestId: req(5),
      actor: accountActor,
      payload: { familyId, expiresAt: "2026-09-10T00:00:00.000Z", maxClaims: 3 },
    },
    mom,
  );
  expect(inviteRes.ok).toBe(true);
  const code = inviteRes.ok ? (inviteRes.data as { code: string }).code : "";

  const previewRes = await api.handle(
    {
      action: "PREVIEW_FAMILY_INVITATION",
      requestId: req(6),
      actor: accountActor,
      payload: { code },
    },
    dad,
  );
  expect(previewRes.ok).toBe(true);
  if (previewRes.ok) {
    expect(previewRes.data).toMatchObject({
      familyId,
      familyName: "向阳之家",
      childCount: 1,
    });
  }

  const claimRes = await api.handle(
    {
      action: "CLAIM_FAMILY_INVITATION",
      requestId: req(7),
      actor: accountActor,
      payload: { code },
    },
    dad,
  );
  expect(claimRes.ok).toBe(true);
  if (claimRes.ok) {
    expect(claimRes.data).toMatchObject({ familyId, familyName: "向阳之家", role: "GUARDIAN" });
  }

  const dadShell = await api.handle(
    { action: "GET_ACCOUNT_SHELL", requestId: req(8), actor: accountActor, payload: {} },
    dad,
  );
  expect(dadShell.ok).toBe(true);
  if (dadShell.ok) {
    const families = (
      dadShell.data as { families: { id: string; children: { nickname: string }[] }[] }
    ).families;
    expect(families).toHaveLength(1);
    expect(families[0]?.id).toBe(familyId);
    expect(families[0]?.children[0]?.nickname).toBe("小禾");
  }
});

it("handles parent subscription requests safely and enforces reminder throttle window", async () => {
  const storage = new Map<string, unknown>();
  const requestSubscribeMessage = vi.fn().mockResolvedValue({ "tmpl-review": "accept" });
  vi.stubGlobal("wx", {
    getStorageSync: (k: string) => storage.get(k),
    setStorageSync: (k: string, v: unknown) => storage.set(k, v),
    requestSubscribeMessage,
  });

  const unconfigured = await requestParentSubscription();
  expect(unconfigured).toEqual({ status: "UNCONFIGURED", acceptedCount: 0 });

  const accepted = await requestParentSubscription(["SUBMISSION_REVIEW"], {
    SUBMISSION_REVIEW: "tmpl-review",
    GROUP_TASK: "",
  });
  expect(accepted).toEqual({ status: "ACCEPTED", acceptedCount: 1 });
  expect(requestSubscribeMessage).toHaveBeenCalledWith({ tmplIds: ["tmpl-review"] });

  expect(shouldThrottleReminder("fam-1:review", 1_000_000, 7_200_000)).toBe(false);
  expect(shouldThrottleReminder("fam-1:review", 2_000_000, 7_200_000)).toBe(true);
  expect(shouldThrottleReminder("fam-1:review", 9_000_000, 7_200_000)).toBe(false);
});

it("validates MP3/AAC audio media types and separates images from audio on load", async () => {
  expect(() =>
    assertValidMediaInput({ mimeType: "audio/mpeg", byteSize: 2048, retentionDays: 15 }),
  ).not.toThrow();
  expect(() =>
    assertValidMediaInput({ mimeType: "audio/aac", byteSize: 2048, retentionDays: 15 }),
  ).not.toThrow();

  const mp3Base64 = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00]).toString(
    "base64",
  );
  const calls: unknown[] = [];
  const audioId = await uploadAudioEvidence(
    {
      async execute(action, payload) {
        calls.push({ action, payload });
        return {
          ok: true,
          data:
            action === "CREATE_UPLOAD_INTENT"
              ? { asset: { id: "audio-1" } }
              : { id: "audio-1", status: "ACTIVE" },
        };
      },
    },
    "assign-1",
    mp3Base64,
    "mp3",
  );
  expect(audioId).toBe("audio-1");
  expect(calls[0]).toMatchObject({
    action: "CREATE_UPLOAD_INTENT",
    payload: { mimeType: "audio/mpeg", retentionDays: 15 },
  });

  const loaded = await loadMediaUrls(["img-1", "audio-1"], async (id) =>
    id === "audio-1"
      ? { downloadUrl: "https://cdn.example/voice.mp3", mimeType: "audio/mpeg" }
      : { downloadUrl: "https://cdn.example/photo.jpg", mimeType: "image/jpeg" },
  );
  expect(loaded).toEqual({
    urls: ["https://cdn.example/photo.jpg"],
    audioUrls: ["https://cdn.example/voice.mp3"],
    expiredCount: 0,
  });
});

it("resolves free-tier defaults and plan-based media quota policies", () => {
  expect(resolveMediaQuotaPolicy()).toEqual({
    retentionDays: 15,
    maxImagesPerSubmission: 3,
    maxAudioPerSubmission: 1,
    maxAudioSeconds: 60,
  });
  expect(
    resolveMediaQuotaPolicy({
      quotas: {
        mediaRetentionDays: 365,
        maxImagesPerSubmission: 9,
        maxAudioPerSubmission: 3,
      },
    }),
  ).toEqual({
    retentionDays: 365,
    maxImagesPerSubmission: 9,
    maxAudioPerSubmission: 3,
    maxAudioSeconds: 60,
  });
});
