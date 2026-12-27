import { createSubmittedTaskScenario } from "../helpers/task-scenario.js";
import { expect, it } from "vitest";
import { createCoreApi } from "../../src/application/core-api.js";
import { WeeklyReportService } from "../../src/application/weekly-report-service.js";
import { TaskService } from "../../src/application/task-service.js";
import type { ActorContext } from "../../src/domain/model.js";
import { createIdentityScenario } from "../helpers/identity-scenario.js";

it("creates a teacher-only weekly projection and revokes it when the group relationship ends", async () => {
  const seed = await createIdentityScenario(1);
  const otherAccount = await seed.identity.createAccount({
    openId: "wx-weekly-other-teacher",
    requestId: "weekly-other-teacher-account",
  });
  const otherTeacher: ActorContext = { accountId: otherAccount.id, mode: "ACCOUNT" };
  await seed.identity.bindGroupRole(seed.teacher, {
    accountId: otherTeacher.accountId,
    groupId: seed.group.id,
    requestId: "weekly-other-teacher-role",
    role: "TEACHER",
  });
  const tasks = new TaskService(seed.harness);
  const input = {
    allowLateSubmission: true,
    category: "LANGUAGE" as const,
    dueAt: "2026-09-05T13:00:00.000Z",
    estimatedMinutes: 15,
    groupId: seed.group.id,
    importance: "REQUIRED" as const,
    occurrenceDate: "2026-09-05",
    requiresAcademicReview: true,
    schedule: { date: "2026-09-05", kind: "ONCE" as const },
    startsAt: "2026-09-05T08:00:00.000Z",
    submissionMode: "CONFIRM" as const,
  };
  await tasks.publishGroupTask(seed.teacher, {
    ...input,
    requestId: "weekly-own-school-task",
    title: "我的学校任务",
  });
  await tasks.publishGroupTask(otherTeacher, {
    ...input,
    requestId: "weekly-other-school-task",
    title: "其他教师任务",
  });
  await tasks.publishFamilyTask(seed.guardian, {
    ...input,
    childIds: [seed.firstChild.id],
    familyId: seed.family.id,
    requestId: "weekly-family-task",
    title: "家庭任务",
  });
  const reports = new WeeklyReportService(seed.harness);
  await reports.generatePreviousWeekSnapshots("2026-09-06T16:00:00.000Z");
  const mine = await reports.listTeacherSnapshots(seed.teacher, seed.group.id);
  expect(mine.reports).toMatchObject([
    {
      childId: seed.firstChild.id,
      groupId: seed.group.id,
      publisherAccountId: seed.teacher.accountId,
      weekStart: "2026-08-31",
      counts: { total: 1, pending: 1 },
    },
  ]);
  expect(JSON.stringify(mine)).not.toMatch(
    /family|sunlight|treeStart|treeEnd|harvests|defaultRewards|members/i,
  );
  const other = await reports.listTeacherSnapshots(otherTeacher, seed.group.id);
  expect(other.reports).toHaveLength(1);
  expect(other.reports[0]?.publisherAccountId).toBe(otherTeacher.accountId);
  const membership = seed.memberships[0];
  if (!membership) throw new Error("missing child membership");
  await seed.invitations.withdrawChild(seed.guardian, {
    childId: seed.firstChild.id,
    childGroupMembershipId: membership.id,
    requestId: "weekly-withdraw-child",
  });
  expect(await reports.listTeacherSnapshots(seed.teacher, seed.group.id)).toEqual({
    reports: [],
    hasMore: false,
  });
});

it("exposes the teacher projection only through teacher report actions", async () => {
  const seed = await createIdentityScenario(1);
  const task = await new TaskService(seed.harness).publishGroupTask(seed.teacher, {
    allowLateSubmission: true,
    category: "LANGUAGE",
    dueAt: "2026-09-05T13:00:00.000Z",
    estimatedMinutes: 15,
    groupId: seed.group.id,
    importance: "REQUIRED",
    occurrenceDate: "2026-09-05",
    requestId: "teacher-report-api-task",
    requiresAcademicReview: true,
    schedule: { date: "2026-09-05", kind: "ONCE" },
    startsAt: "2026-09-05T08:00:00.000Z",
    submissionMode: "CONFIRM",
    title: "教师 API 周报任务",
  });
  await new WeeklyReportService(seed.harness).generatePreviousWeekSnapshots(
    "2026-09-06T16:00:00.000Z",
  );
  const api = createCoreApi(seed.harness);
  const list = await api.handle(
    { action: "GET_TEACHER_WEEKLY_REPORTS", payload: { groupId: seed.group.id } },
    { openId: "wx-scenario-teacher" },
  );
  expect(list).toMatchObject({
    ok: true,
    data: { reports: [{ publisherAccountId: seed.teacher.accountId }] },
  });
  const report = await api.handle(
    {
      action: "GET_TEACHER_WEEKLY_REPORT",
      payload: { childId: seed.firstChild.id, groupId: seed.group.id, weekStart: "2026-08-31" },
    },
    { openId: "wx-scenario-teacher" },
  );
  expect(report).toMatchObject({ ok: true, data: { publisherAccountId: seed.teacher.accountId } });
  expect(
    await api.handle(
      { action: "GET_WEEKLY_REPORTS", payload: { childId: seed.firstChild.id } },
      { openId: "wx-scenario-teacher" },
    ),
  ).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  expect(
    await api.handle(
      { action: "GET_TEACHER_WEEKLY_REPORTS", payload: { groupId: seed.group.id } },
      { openId: "wx-scenario-guardian" },
    ),
  ).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  expect(task.publisherAccountId).toBe(seed.teacher.accountId);
});

it("keeps a large class together at the page boundary and rechecks disclosure on every read", async () => {
  const s = await createSubmittedTaskScenario("ORGANIZATION", "CONFIRM", 13);
  const reports = new WeeklyReportService(s.harness);
  const member = s.memberships[0];
  if (!member) throw new Error("missing membership");
  const group = s.group.id;
  const childId = member.childId;
  await reports.generatePreviousWeekSnapshots("2026-09-06T16:00:00Z");
  const view = await reports.listTeacherSnapshots(s.teacher, group);
  expect(view.reports).toHaveLength(13);
  const first = view.reports[0];
  if (!first) throw new Error("expected report");
  await s.harness.repository.transaction(async (tx) => {
    await tx.update("childGroupMemberships", member.id, {
      disclosure: { ...member.disclosure, displayName: false },
    });
    await tx.insert("teacherWeeklyReports", {
      ...first,
      id: "previous-week",
      weekStart: "2026-08-24",
    });
  });
  const masked = await reports.listTeacherSnapshots(s.teacher, group);
  expect(masked.hasMore).toBe(true);
  expect(masked.reports.find((report) => report.childId === childId)?.childLabel).toBe(
    "未披露昵称",
  );
  expect(await reports.teacherSnapshot(s.teacher, group, childId, "2026-08-31")).toMatchObject({
    childLabel: "未披露昵称",
  });
  const last = await reports.listTeacherSnapshots(s.teacher, group, masked.nextBefore);
  expect(last.reports.map((item) => item.weekStart)).toEqual(["2026-08-24"]);
  await expect(reports.listTeacherSnapshots(s.teacher, group, "2026-09-01")).rejects.toMatchObject({
    code: "INVALID_INPUT",
  });
  await expect(
    reports.teacherSnapshot(s.teacher, group, childId, "2026-09-02"),
  ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  await expect(
    reports.teacherSnapshot(s.teacher, group, childId, "2026-08-17"),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  await s.invitations.withdrawChild(s.guardian, {
    childId,
    childGroupMembershipId: member.id,
    requestId: "weekly-disclosure-withdraw",
  });
  await expect(
    reports.teacherSnapshot(s.teacher, group, childId, "2026-08-31"),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});
