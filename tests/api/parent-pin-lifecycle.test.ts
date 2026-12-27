import { describe, expect, it, vi } from "vitest";
import { createCoreApi } from "../../src/application/core-api.js";
import { createWechatCurrentIdentity } from "../../src/infrastructure/wechat-current-identity.js";
import { createSubmittedTaskScenario } from "../helpers/task-scenario.js";

async function fixture() {
  const seed = await createSubmittedTaskScenario("FAMILY", "CONFIRM", 2);
  const confirm = vi.fn(async (code: string) => {
    if (code !== "fresh-code") throw new Error("identity rejected");
  });
  const api = createCoreApi({ ...seed.harness, currentWechatIdentity: { confirm } });
  let next = 0;
  const call = (
    action: string,
    payload: Record<string, unknown> = {},
    requestId = `parent-pin-request-${++next}`,
  ) =>
    api.handle(
      { action, payload: { childId: seed.firstChild.id, ...payload }, requestId },
      { openId: "wx-scenario-guardian", callerAppId: "consumer" },
    );
  const setup = async () => {
    const result = await call("SET_PARENT_PIN", { pin: "123456" });
    if (!result.ok) throw new Error(result.error.message);
    return result.data as { token: string; recoveryCode: string; expiresAt: string };
  };
  return { ...seed, call, setup, confirm, api };
}

describe("PIN credentials and current authorization", () => {
  it("protects the queue, review detail and approval only after setup", async () => {
    const f = await fixture();
    const payload = {
      childId: f.firstChild.id,
      kind: "FAMILY",
      assignmentId: f.assignment.id,
      decision: "APPROVE",
    };
    expect(await f.call("GET_REVIEW_QUEUE", payload)).toMatchObject({ ok: true });
    const grant = await f.setup();
    for (const action of ["GET_PARENT_REVIEW_DETAIL", "GET_REVIEW_QUEUE", "FAMILY_REVIEW"]) {
      expect(await f.call(action, payload)).toMatchObject({
        ok: false,
        error: { code: "PIN_REQUIRED" },
      });
    }
    expect(await f.call("GET_ASSIGNMENT_DETAIL", payload)).toMatchObject({ ok: true });
    expect(
      await f.call("GET_PARENT_REVIEW_DETAIL", { ...payload, pinToken: grant.token }),
    ).toMatchObject({ ok: true });
    expect(await f.harness.repository.query("sunlightLedgers")).toHaveLength(0);
  });
  it("rejects a token in another active family or another authenticated guardian account", async () => {
    const f = await fixture();
    const grant = await f.setup();
    for (const [actor, openId] of [
      [f.guardian, "wx-scenario-guardian"],
      [f.teacher, "wx-scenario-teacher"],
    ] as const) {
      const family = await f.identity.createFamily(actor, {
        name: "另一个家庭",
        requestId: `pin-other-family-${actor.accountId}`,
      });
      const child = await f.identity.addChild(actor, {
        familyId: family.id,
        nickname: "另一个孩子",
        requestId: `pin-other-child-${actor.accountId}`,
      });
      expect(
        await f.api.handle(
          {
            action: "GET_REVIEW_QUEUE",
            payload: { kind: "FAMILY", childId: child.id, pinToken: grant.token },
          },
          { openId },
        ),
      ).toMatchObject({ ok: false, error: { code: "PIN_REQUIRED" } });
    }
  });
  it.each(["12345", "1234567", "abcdef", "１２３４５６", 123456, " 123456"])(
    "rejects non-exact digit PIN %s",
    async (pin) => {
      const f = await fixture();
      expect(await f.call("SET_PARENT_PIN", { pin })).toMatchObject({
        ok: false,
        error: { code: "INVALID_INPUT" },
      });
    },
  );
  it("stores only salted hashes and scoped token hash; never generic receipts or plaintext", async () => {
    const f = await fixture();
    const grant = await f.setup();
    expect(grant.token).toMatch(/^[a-f0-9]{64}$/);
    expect(grant.recoveryCode).toHaveLength(48);
    expect(grant).not.toHaveProperty("pin");
    expect(await f.call("SET_FAMILY_FOCUS", { pinToken: grant.token })).toMatchObject({
      ok: false,
      error: { code: "INVALID_COMMAND" },
    });
    const stored = JSON.stringify(
      await Promise.all([
        f.harness.repository.query("parentPinCredentials"),
        f.harness.repository.query("parentPinAuthorizations"),
        f.harness.repository.query("parentPinOperations"),
        f.harness.repository.query("commandReceipts"),
      ]),
    );
    for (const secret of ["123456", grant.token, grant.recoveryCode])
      expect(stored).not.toContain(secret);
    expect(await f.call("SET_PARENT_PIN", { pin: "123456" })).toMatchObject({
      ok: false,
      error: { code: "ALREADY_EXISTS" },
    });
    expect(
      await f.call("GET_REVIEW_QUEUE", { kind: "FAMILY", pinToken: grant.token }),
    ).toMatchObject({ ok: true });
    expect(
      await f.call("GET_REVIEW_QUEUE", {
        kind: "FAMILY",
        childId: f.children[1]?.id,
        pinToken: grant.token,
      }),
    ).toMatchObject({ ok: false, error: { code: "PIN_REQUIRED" } });
  });
  it("persists failures outside thrown transaction and locks after five attempts", async () => {
    const f = await fixture();
    await f.setup();
    for (let i = 0; i < 5; i++)
      expect(await f.call("VERIFY_PARENT_PIN", { pin: "000000" })).toMatchObject({
        ok: false,
        error: { code: i === 4 ? "PIN_LOCKED" : "PIN_INVALID" },
      });
    expect(await f.call("VERIFY_PARENT_PIN", { pin: "123456" })).toMatchObject({
      ok: false,
      error: { code: "PIN_LOCKED" },
    });
    f.harness.clock.set("2026-09-05T09:16:00.000Z");
    expect(await f.call("VERIFY_PARENT_PIN", { pin: "123456" })).toMatchObject({ ok: true });
  });
  it("expiry, ownership and rotation guard approval replay and history", async () => {
    const f = await fixture();
    const grant = await f.setup();
    const approval = {
      assignmentId: f.assignment.id,
      decision: "APPROVE",
      note: "private parent note",
      pinToken: grant.token,
    };
    expect(await f.call("FAMILY_REVIEW", approval, "same-approval-request")).toMatchObject({
      ok: true,
    });
    expect(await f.call("FAMILY_REVIEW", approval, "same-approval-request")).toMatchObject({
      ok: true,
    });
    expect(await f.harness.repository.query("sunlightLedgers")).toHaveLength(1);
    expect(
      await f.call("GET_REVIEW_QUEUE", { kind: "FAMILY", pinToken: grant.token }),
    ).toMatchObject({ ok: true, data: { items: [] } });
    expect(
      await f.harness.repository.query("reviewRecords", { assignmentId: f.assignment.id }),
    ).toMatchObject([{ note: "private parent note" }]);
    for (const action of [
      "GET_PARENT_TASK_CENTER",
      "GET_PARENT_DASHBOARD",
      "GET_ASSIGNMENT_DETAIL",
    ]) {
      const result = await f.call(action, { assignmentId: f.assignment.id, date: "2026-09-05" });
      expect(result.ok).toBe(true);
      expect(JSON.stringify(result)).not.toContain("private parent note");
    }
    f.harness.clock.set("2026-09-05T09:05:00.000Z");
    expect(await f.call("FAMILY_REVIEW", approval, "same-approval-request")).toMatchObject({
      ok: false,
      error: { code: "PIN_EXPIRED" },
    });
    const fresh = await f.call("VERIFY_PARENT_PIN", { pin: "123456" });
    if (!fresh.ok) throw new Error("verify");
    await f.call("CHANGE_PARENT_PIN", { oldPin: "123456", pin: "654321", loginCode: "fresh-code" });
    expect(
      await f.call("GET_REVIEW_QUEUE", {
        kind: "FAMILY",
        pinToken: (fresh.data as { token: string }).token,
      }),
    ).toMatchObject({ ok: false, error: { code: "PIN_EXPIRED" } });
  });
  it("requires actual proof plus recovery, rotates recovery, and never reissues secrets on replay", async () => {
    const f = await fixture();
    const grant = await f.setup();
    expect(
      await f.call("RESET_PARENT_PIN", {
        pin: "654321",
        recoveryCode: grant.recoveryCode,
        verified: true,
      }),
    ).toMatchObject({ ok: false });
    expect(
      await f.call("RESET_PARENT_PIN", {
        pin: "654321",
        recoveryCode: "wrong",
        loginCode: "fresh-code",
      }),
    ).toMatchObject({ ok: false, error: { code: "PIN_INVALID" } });
    const request = { pin: "654321", recoveryCode: grant.recoveryCode, loginCode: "fresh-code" };
    const reset = await f.call("RESET_PARENT_PIN", request, "reset-replay-request");
    expect(reset.ok).toBe(true);
    expect(await f.call("RESET_PARENT_PIN", request, "reset-replay-request")).toMatchObject({
      ok: false,
      error: { code: "PIN_RETRY_REQUIRED" },
    });
    expect(await f.call("RESET_PARENT_PIN", request)).toMatchObject({
      ok: false,
      error: { code: "PIN_INVALID" },
    });
    expect(await f.call("VERIFY_PARENT_PIN", { pin: "123456" })).toMatchObject({ ok: false });
    expect(await f.call("VERIFY_PARENT_PIN", { pin: "654321" })).toMatchObject({ ok: true });
    expect(f.confirm).toHaveBeenCalledWith("fresh-code", "consumer", "wx-scenario-guardian");
    await f.harness.repository.transaction(async (tx) => {
      for (const link of await tx.query("guardianLinks", { childId: f.firstChild.id }))
        await tx.update("guardianLinks", link.id, { status: "WITHDRAWN" });
    });
    expect(
      await f.call("GET_REVIEW_QUEUE", { kind: "FAMILY", pinToken: grant.token }),
    ).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  });
});

it("creates the wechat adapter without reading global fetch so Node 16 cloud startup can load", () => {
  const original = globalThis.fetch;
  Reflect.deleteProperty(globalThis, "fetch");
  try {
    expect(() =>
      createWechatCurrentIdentity({
        TASK_CHECKIN_PIN_CLIENT_APP_ID: "consumer",
        TASK_CHECKIN_PIN_CLIENT_APP_SECRET: "secret",
      }),
    ).not.toThrow();
  } finally {
    globalThis.fetch = original;
  }
});

it("wechat adapter validates consumer AppID/openid and sanitizes failures; configuration fails closed", async () => {
  const request = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ openid: "trusted", session_key: "secret-session" }),
  });
  await expect(
    createWechatCurrentIdentity({}, request).confirm("code", "consumer", "trusted"),
  ).rejects.toMatchObject({ code: "IDENTITY_NOT_CONFIGURED" });
  const identity = createWechatCurrentIdentity(
    { TASK_CHECKIN_PIN_CLIENT_APP_ID: "consumer", TASK_CHECKIN_PIN_CLIENT_APP_SECRET: "secret" },
    request,
  );
  await expect(identity.confirm("code", "resource", "trusted")).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await identity.confirm("code", "consumer", "trusted");
  await expect(identity.confirm("code", "consumer", "forged")).rejects.toMatchObject({
    code: "UNAUTHORIZED",
  });
  expect(request).toHaveBeenCalledTimes(2);
});
