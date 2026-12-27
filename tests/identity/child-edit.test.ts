import { createCoreApi } from "../../src/application/core-api.js";
import { expect, it } from "vitest";
import { createIdentityScenario } from "../helpers/identity-scenario.js";

it("lets a family administrator rename only a child in their own family and records the change", async () => {
  const seed = await createIdentityScenario(1);
  const child = seed.firstChild;
  const updated = await seed.identity.updateChild(seed.guardian, {
    childId: child.id,
    familyId: seed.family.id,
    nickname: "新昵称",
    requestId: "child-edit-own-0001",
  });

  expect(updated).toMatchObject({ id: child.id, nickname: "新昵称" });
  expect(await seed.harness.repository.read("children", child.id)).toMatchObject({
    nickname: "新昵称",
  });
  expect(
    await seed.harness.repository.query("auditLogs", {
      action: "CHILD_UPDATED",
      resourceId: child.id,
    }),
  ).toHaveLength(1);
});

it("rejects a rename when the child is outside the requested family", async () => {
  const seed = await createIdentityScenario(1);
  const otherFamily = await seed.identity.createFamily(seed.guardian, {
    name: "另一个家庭",
    requestId: "child-edit-other-family-0001",
  });

  await expect(
    seed.identity.updateChild(seed.guardian, {
      childId: seed.firstChild.id,
      familyId: otherFamily.id,
      nickname: "不应修改",
      requestId: "child-edit-cross-family-0001",
    }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
});

it("checks admin scope, validates nickname and replays the same rename once", async () => {
  const s = await createIdentityScenario(1);
  const api = createCoreApi(s.harness);
  const input = { childId: s.firstChild.id, familyId: s.family.id, nickname: "小新" };
  const call = (payload: object, openId = "wx-scenario-guardian") =>
    api.handle({ action: "UPDATE_CHILD", requestId: "edit-child-replay", payload }, { openId });
  for (const payload of [
    {},
    { ...input, childId: "" },
    { ...input, familyId: "" },
    { ...input, nickname: "  " },
    { ...input, nickname: "字".repeat(41) },
  ])
    expect(await call(payload)).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
  expect(await call(input, "wx-scenario-teacher")).toMatchObject({
    ok: false,
    error: { code: "FORBIDDEN" },
  });
  const result = await call(input);
  expect(result).toMatchObject({ ok: true, data: { nickname: "小新" } });
  expect(await call(input)).toEqual(result);
  expect(await s.harness.repository.query("auditLogs", { action: "CHILD_UPDATED" })).toHaveLength(
    1,
  );
  await s.harness.repository.transaction((tx) =>
    tx.update("children", input.childId, { status: "INACTIVE" }),
  );
  await expect(
    s.identity.updateChild(s.guardian, { ...input, requestId: "rename-inactive" }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
});
