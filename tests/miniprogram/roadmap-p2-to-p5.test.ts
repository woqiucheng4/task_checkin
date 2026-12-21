import { afterEach, expect, it, vi } from "vitest";
import { resolveMediaQuotaPolicy } from "../../src/domain/entitlements.js";
import { assertValidMediaInput } from "../../src/domain/media.js";
import { createHarness } from "../helpers/harness.js";
import { createCoreApi } from "../../src/application/core-api.js";
import { FakeMediaStorage, FakeOcrProvider } from "../helpers/media-fakes.js";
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
    taskDraftProvider: new FakeOcrProvider({
      confidence: 1,
      provider: "fake",
      providerVersion: "1",
    }),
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

it("allows 15-day audio upload for SUBMISSION_EVIDENCE and rejects audio for TASK_SOURCE/AVATAR", async () => {
  expect(() =>
    assertValidMediaInput({
      mimeType: "audio/mpeg",
      byteSize: 2048,
      retentionDays: 90,
      purpose: "TASK_SOURCE",
    }),
  ).toThrow();
  expect(() =>
    assertValidMediaInput({
      mimeType: "audio/aac",
      byteSize: 2048,
      retentionDays: 90,
      purpose: "AVATAR",
    }),
  ).toThrow();

  const harness = createHarness();
  const api = createCoreApi({
    clock: harness.clock,
    ids: harness.ids,
    repository: harness.repository,
    mediaStorage: new FakeMediaStorage(),
    taskDraftProvider: new FakeOcrProvider({
      confidence: 1,
      provider: "fake",
      providerVersion: "1",
    }),
  });
  const mom = { openId: "openid-media-mom" };
  const accountActor = { mode: "ACCOUNT" as const };
  const req = (n: number) => `media-retention-test-${String(n).padStart(4, "0")}`;

  await api.handle(
    { action: "BOOTSTRAP_ACCOUNT", requestId: req(1), actor: accountActor, payload: {} },
    mom,
  );
  const famRes = await api.handle(
    {
      action: "CREATE_FAMILY",
      requestId: req(2),
      actor: accountActor,
      payload: { name: "音频测试之家" },
    },
    mom,
  );
  const familyId = famRes.ok ? (famRes.data as { id: string }).id : "";
  const childRes = await api.handle(
    {
      action: "ADD_CHILD",
      requestId: req(3),
      actor: accountActor,
      payload: { familyId, nickname: "小音", grade: 1 },
    },
    mom,
  );
  const childId = childRes.ok ? (childRes.data as { id: string }).id : "";
  const assignRes = await api.handle(
    {
      action: "PUBLISH_FAMILY_TASK",
      requestId: req(4),
      actor: accountActor,
      payload: {
        allowLateSubmission: true,
        estimatedMinutes: 15,
        familyId,
        childIds: [childId],
        title: "朗读课文",
        category: "READING",
        importance: "REQUIRED",
        submissionMode: "PHOTO",
        requiresAcademicReview: false,
        occurrenceDate: "2026-09-01",
        startsAt: "2026-09-01T00:00:00.000Z",
        dueAt: "2026-09-01T15:59:00.000Z",
        schedule: { kind: "ONCE", date: "2026-09-01" },
      },
    },
    mom,
  );
  expect(assignRes.ok).toBe(true);
  const assignments = await harness.repository.query("taskAssignments");
  const assignmentId = assignments[0]?.id ?? "";

  const audioIntent = await api.handle(
    {
      action: "CREATE_UPLOAD_INTENT",
      requestId: req(5),
      actor: accountActor,
      payload: {
        purpose: "SUBMISSION_EVIDENCE",
        assignmentId,
        childId,
        mimeType: "audio/mpeg",
        byteSize: 4096,
        retentionDays: 15,
      },
    },
    mom,
  );
  expect(audioIntent.ok).toBe(true);

  const taskSourceAudio = await api.handle(
    {
      action: "CREATE_UPLOAD_INTENT",
      requestId: req(6),
      actor: accountActor,
      payload: {
        purpose: "TASK_SOURCE",
        ownerScope: { kind: "FAMILY", familyId },
        mimeType: "audio/mpeg",
        byteSize: 4096,
        retentionDays: 90,
      },
    },
    mom,
  );
  expect(taskSourceAudio.ok).toBe(false);
});

it("stops and destroys previous InnerAudioContext on repeat play and onUnload in parent review-detail", async () => {
  vi.resetModules();
  const created: {
    src: string;
    play: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    onEnded: ReturnType<typeof vi.fn>;
    onError: ReturnType<typeof vi.fn>;
  }[] = [];
  vi.stubGlobal("wx", {
    showToast: vi.fn(),
    createInnerAudioContext: () => {
      const ctx = {
        src: "",
        play: vi.fn(),
        stop: vi.fn(),
        destroy: vi.fn(),
        onEnded: vi.fn(),
        onError: vi.fn(),
      };
      created.push(ctx);
      return ctx;
    },
  });
  let definition:
    | {
        data: Record<string, unknown>;
        playAudio(
          this: MiniPageInstance,
          event: { currentTarget: { dataset: { url?: string } } },
        ): void;
        onUnload(this: MiniPageInstance): void;
      }
    | undefined;
  vi.stubGlobal("Page", (value: typeof definition) => {
    definition = value;
  });
  await import("../../miniprogram/pages/parent/review-detail/index.js");
  if (!definition) throw new Error("Missing parent review-detail page definition");
  const page = {
    ...definition,
    data: structuredClone(definition.data),
    setData(value: object) {
      Object.assign(this.data, value);
    },
  };

  page.playAudio({ currentTarget: { dataset: { url: "https://cdn.example/a.mp3" } } });
  expect(created).toHaveLength(1);
  expect(page.data.playingAudio).toBe("https://cdn.example/a.mp3");

  // Playing a different URL stops and destroys the first audio context
  page.playAudio({ currentTarget: { dataset: { url: "https://cdn.example/b.mp3" } } });
  expect(created).toHaveLength(2);
  expect(created[0]?.stop).toHaveBeenCalledTimes(1);
  expect(created[0]?.destroy).toHaveBeenCalledTimes(1);
  expect(page.data.playingAudio).toBe("https://cdn.example/b.mp3");

  // Unloading the page stops and destroys the active audio context
  page.onUnload();
  expect(created[1]?.stop).toHaveBeenCalledTimes(1);
  expect(created[1]?.destroy).toHaveBeenCalledTimes(1);
  expect(page.data.playingAudio).toBe("");
});

it("bootstraps accountShell before PREVIEW_FAMILY_INVITATION on shared/invitation familyMode", async () => {
  vi.resetModules();
  const order: string[] = [];
  vi.doMock("../../miniprogram/services/session-runtime.js", () => ({
    accountShell: vi.fn(async () => {
      order.push("accountShell");
      return { families: [], groups: [], children: [] };
    }),
    command: vi.fn(async (action: string) => {
      order.push(action);
      return {
        familyId: "fam-1",
        familyName: "测试之家",
        childCount: 1,
        alreadyMember: false,
      };
    }),
    rememberPendingInvite: vi.fn(),
    clearPendingInvite: vi.fn(),
    readPendingInvite: vi.fn(() => ""),
    rememberChild: vi.fn(),
    showError: vi.fn(),
  }));
  vi.stubGlobal("wx", {
    showToast: vi.fn(),
    reLaunch: vi.fn(),
  });
  let definition:
    | {
        data: Record<string, unknown>;
        onLoad(this: MiniPageInstance, query: { code?: string; kind?: string }): Promise<void>;
      }
    | undefined;
  vi.stubGlobal("Page", (value: typeof definition) => {
    definition = value;
  });
  await import("../../miniprogram/pages/shared/invitation/index.js");
  if (!definition) throw new Error("Missing shared/invitation page definition");
  const page = {
    ...definition,
    data: structuredClone(definition.data),
    setData(value: object) {
      Object.assign(this.data, value);
    },
  };

  await page.onLoad({ code: "FAM-1234", kind: "family" });
  expect(order).toEqual(["accountShell", "PREVIEW_FAMILY_INVITATION"]);
  expect(page.data.familyName).toBe("测试之家");
  vi.doUnmock("../../miniprogram/services/session-runtime.js");
});
