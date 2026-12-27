import { createCloudFunctionHandler } from "../../cloudfunctions/coreApi/handler.js";
import { describe, expect, it } from "vitest";
import { createCoreApi } from "../../src/application/core-api.js";
import { MvpPolicy } from "../../src/application/mvp-policy.js";
import {
  WeeklyReportService,
  type WeeklyReportPage,
} from "../../src/application/weekly-report-service.js";
import { createSubmittedTaskScenario } from "../helpers/task-scenario.js";
import { authorizeParentPin } from "../helpers/parent-pin.js";

async function setup() {
  const seed = await createSubmittedTaskScenario();
  const api = createCoreApi({ ...seed.harness, mvpPolicy: new MvpPolicy({ enabled: true }) });
  const call = (
    action: string,
    payload: Record<string, unknown> = {},
    openId = "wx-scenario-guardian",
  ) => api.handle({ action, payload: { childId: seed.firstChild.id, ...payload } }, { openId });
  return { ...seed, api, call };
}

async function parentReports(s: Awaited<ReturnType<typeof setup>>) {
  const result = await s.call("GET_WEEKLY_REPORTS");
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error.message);
  return result.data as WeeklyReportPage;
}

describe("Shanghai weekly report snapshots", () => {
  it("keeps parent GET requests read-only before a scheduled snapshot exists", async () => {
    const s = await setup();
    const before = await s.harness.repository.query("weeklyReports");
    const page = await parentReports(s);
    expect(page).toEqual({ reports: [], hasMore: false });
    expect(await s.harness.repository.query("weeklyReports")).toEqual(before);
  });

  it("generates only the previous complete Shanghai week and is idempotent", async () => {
    const s = await setup();
    const reports = new WeeklyReportService(s.harness);
    await reports.generatePreviousWeekSnapshots("2026-09-06T16:00:00.000Z");
    const first = await parentReports(s);
    expect(first.reports).toMatchObject([
      {
        childId: s.firstChild.id,
        weekStart: "2026-08-31",
        totals: { total: 1, pending: 1 },
        revision: 1,
      },
    ]);
    const stored = await s.harness.repository.query("weeklyReports");
    await reports.generatePreviousWeekSnapshots("2026-09-06T16:00:00.000Z");
    expect(await s.harness.repository.query("weeklyReports")).toEqual(stored);
    expect((await parentReports(s)).reports).toEqual(first.reports);
  });

  it("does not rewrite a generated history after a late parent decision", async () => {
    const s = await setup();
    const reports = new WeeklyReportService(s.harness);
    await reports.generatePreviousWeekSnapshots("2026-09-06T16:00:00.000Z");
    const before = (await parentReports(s)).reports[0];
    if (!before) throw new Error("missing generated snapshot");
    const pinToken = await authorizeParentPin(s.api, s.firstChild.id);
    const review = await s.api.handle(
      {
        action: "FAMILY_REVIEW",
        payload: {
          childId: s.firstChild.id,
          assignmentId: s.assignment.id,
          decision: "APPROVE",
          pinToken,
        },
        requestId: "weekly-snapshot-late-review",
      },
      { openId: "wx-scenario-guardian" },
    );
    expect(review.ok).toBe(true);
    await reports.generatePreviousWeekSnapshots("2026-09-06T16:00:00.000Z");
    const after = (await parentReports(s)).reports[0];
    expect(after).toEqual(before);
  });

  it("rechecks parent scope when listing a generated snapshot", async () => {
    const s = await setup();
    await new WeeklyReportService(s.harness).generatePreviousWeekSnapshots(
      "2026-09-06T16:00:00.000Z",
    );
    expect(
      await s.call("GET_WEEKLY_REPORT", { weekStart: "2026-08-31" }, "wx-scenario-teacher"),
    ).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  });
});

it("keeps weekly snapshots on the timer path and refuses a client-supplied timer", async () => {
  const s = await setup();
  const weekly = new WeeklyReportService(s.harness);
  const event = {
    Type: "Timer",
    TriggerName: "weeklyReportSnapshot",
    Time: "2026-09-06T16:00:00Z",
  };
  const run = (caller: { OPENID?: string; APPID?: string }) =>
    createCloudFunctionHandler(
      s.api,
      () => caller,
      () => false,
      () => true,
      (time) => weekly.generatePreviousWeekSnapshots(time),
    )(event, {});
  expect(await run({ OPENID: "wx-scenario-guardian", APPID: "app" })).toMatchObject({ ok: false });
  expect((await parentReports(s)).reports).toHaveLength(0);
  expect(await run({})).toEqual({ ok: true });
  expect((await parentReports(s)).reports).toHaveLength(1);
});

it("paginates past weeks without repeats and rejects invalid week boundaries", async () => {
  const s = await setup();
  const service = new WeeklyReportService(s.harness);
  const id = s.firstChild.id;
  for (let week = -1; week < 13; week++) {
    await service.generatePreviousWeekSnapshots(
      new Date(Date.parse("2026-09-06T16:00:00Z") + week * 604800000).toISOString(),
    );
  }
  const first = await service.list(s.guardian, id);
  expect(first.reports).toHaveLength(12);
  expect(first.hasMore).toBe(true);
  const last = await service.list(s.guardian, id, first.nextBefore);
  expect(last.reports.map((item) => item.weekStart)).toEqual(["2026-08-31"]);
  expect(last.hasMore).toBe(false);
  expect(await service.detail(s.guardian, id, "2026-08-31")).toEqual(last.reports[0]);
  expect(await s.call("GET_WEEKLY_REPORTS", { beforeWeek: first.nextBefore })).toMatchObject({
    ok: true,
    data: last,
  });
  await expect(service.list(s.guardian, id, "2026-09-01")).rejects.toMatchObject({
    code: "INVALID_INPUT",
  });
  await expect(service.detail(s.guardian, id, "2026-09-01")).rejects.toMatchObject({
    code: "INVALID_INPUT",
  });
  await expect(service.detail(s.guardian, id, "2026-08-24")).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});
it.each(["APPROVE", "WAIVE", "EXCUSE", "REVISION_REQUIRED"])(
  "aggregates the original %s decision without changing family rewards",
  async (decision) => {
    const s = await setup();
    const childId = s.firstChild.id;
    const response = await s.api.handle(
      {
        action: "FAMILY_REVIEW",
        requestId: "weekly-review-original",
        payload: { childId, assignmentId: s.assignment.id, decision, note: "测试说明" },
      },
      { openId: "wx-scenario-guardian" },
    );
    expect(response.ok).toBe(true);
    const service = new WeeklyReportService(s.harness);
    await service.generatePreviousWeekSnapshots("2026-09-06T16:00:00Z");
    const view = await service.detail(s.guardian, childId, "2026-08-31");
    expect(view.bySource.family).toEqual({
      total: 1,
      completed: Number(decision === "APPROVE" || decision === "WAIVE"),
      pending: Number(decision === "REVISION_REQUIRED"),
      notCompleted: Number(decision === "EXCUSE"),
      cancelled: 0,
    });
    expect(JSON.stringify(view)).not.toContain("测试说明");
    if (decision === "APPROVE") {
      expect(view.sunlight).toBeGreaterThan(0);
      expect(view.treeEnd).toMatchObject({
        available: true,
        currentTree: { threshold: 30, progress: view.sunlight },
      });
      expect(await s.call("GET_CHILD_ORCHARD")).toMatchObject({
        ok: true,
        data: { rewardActivities: [{ title: "完成任务", amount: view.sunlight }] },
      });
      await service.generatePreviousWeekSnapshots("2026-09-13T16:00:00Z");
      expect(await service.detail(s.guardian, childId, "2026-09-07")).toMatchObject({
        treeStart: view.treeEnd,
        sunlight: 0,
      });
    } else expect(view.sunlight).toBe(0);
  },
);
it("reads legacy states and counts reward timestamps in half-open weeks", async () => {
  const s = await setup();
  const id = s.firstChild.id;
  await s.harness.repository.transaction(async (tx) => {
    for (const taskState of ["EXPIRED", "CANCELLED", "COMPLETED", "EXCUSED"] as const)
      await tx.insert("taskAssignments", {
        ...s.assignment,
        id: taskState,
        businessKey: taskState,
        taskState,
      });
    for (const [index, createdAt] of ["2026-08-30T16:00:00Z", "2026-09-06T16:00:00Z"].entries())
      await tx.insert("sunlightLedgers", {
        id: `event-${index}`,
        createdAt,
        actorAccountId: s.guardian.accountId,
        reason: index === 1 ? "MANUAL_CORRECTION" : "REVISION_COMPLETED",
        amount: 3,
        childId: id,
        referenceId: s.assignment.id,
        requestId: `time-event-${index}`,
      });
  });
  const service = new WeeklyReportService(s.harness);
  await service.generatePreviousWeekSnapshots("2026-09-06T16:00:00Z");
  expect(await service.detail(s.guardian, id, "2026-08-31")).toMatchObject({
    sunlight: 3,
    totals: { total: 5, notCompleted: 2, cancelled: 1, completed: 1, pending: 1 },
  });
  expect(await s.call("GET_CHILD_ORCHARD")).toMatchObject({
    ok: true,
    data: { rewardActivities: [{ title: "阳光调整" }, { title: "完成订正" }] },
  });
});
