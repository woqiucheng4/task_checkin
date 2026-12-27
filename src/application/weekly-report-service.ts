import type {
  ActorContext,
  TaskAssignment,
  TeacherWeeklyReport,
  WeeklyCounts,
  WeeklyReport,
  WeeklyTreeState,
} from "../domain/model.js";
import { AccessPolicy } from "../domain/policy.js";
import { DomainError } from "../shared/errors.js";
import { addCalendarDays, shanghaiDateAt, shanghaiWeek } from "../shared/time.js";
import type { ApplicationDependencies, Transaction } from "./ports.js";

const PAGE_SIZE = 12;
const methodology =
  "按上海时间周一至周日统计。任务按计划日期和生成时的审核结果计入，确认完成但不发阳光仍计入完成，免除与过期计入未完成，阳光按实际发放时间计入。生成后不再改写。";
export interface WeeklyReportPage {
  reports: WeeklyReport[];
  hasMore: boolean;
  nextBefore?: string;
}

export interface TeacherWeeklyReportPage {
  reports: TeacherWeeklyReport[];
  hasMore: boolean;
  nextBefore?: string;
}

export class WeeklyReportService {
  constructor(private readonly dependencies: ApplicationDependencies) {}

  async list(actor: ActorContext, childId: string, beforeWeek?: string): Promise<WeeklyReportPage> {
    await new AccessPolicy(this.dependencies.repository).requireChildScope(actor, childId);
    if (beforeWeek !== undefined && shanghaiWeek(beforeWeek).weekStart !== beforeWeek)
      throw new DomainError("INVALID_INPUT", "请选择有效的周一起点");
    const reports = (await this.dependencies.repository.query("weeklyReports", { childId }))
      .filter((report) => beforeWeek === undefined || report.weekStart < beforeWeek)
      .sort((left, right) => right.weekStart.localeCompare(left.weekStart));
    const page = reports.slice(0, PAGE_SIZE);
    const nextBefore = page.at(-1)?.weekStart;
    return {
      reports: page,
      hasMore: reports.length > page.length,
      ...(reports.length > page.length && nextBefore ? { nextBefore } : {}),
    };
  }

  async detail(actor: ActorContext, childId: string, weekStart: string): Promise<WeeklyReport> {
    await new AccessPolicy(this.dependencies.repository).requireChildScope(actor, childId);
    if (shanghaiWeek(weekStart).weekStart !== weekStart)
      throw new DomainError("INVALID_INPUT", "请选择有效的周一起点");
    const report = await this.dependencies.repository.read(
      "weeklyReports",
      `${childId}:${weekStart}`,
    );
    if (!report) throw new DomainError("NOT_FOUND", "该周尚无周报");
    return report;
  }

  async listTeacherSnapshots(
    actor: ActorContext,
    groupId: string,
    beforeWeek?: string,
  ): Promise<TeacherWeeklyReportPage> {
    const access = await new AccessPolicy(this.dependencies.repository).requireGroupAccess(
      actor,
      groupId,
    );
    if (beforeWeek !== undefined && shanghaiWeek(beforeWeek).weekStart !== beforeWeek)
      throw new DomainError("INVALID_INPUT", "请选择有效的周一起点");
    const members = new Map(
      (
        await this.dependencies.repository.query("childGroupMemberships", {
          groupId,
          organizationId: access.organizationId,
          status: "ACTIVE",
        })
      ).map((membership) => [membership.childId, membership.disclosure.displayName]),
    );
    const reports = (
      await this.dependencies.repository.query("teacherWeeklyReports", {
        groupId,
        publisherAccountId: actor.accountId,
      })
    )
      .filter(
        (report) =>
          report.organizationId === access.organizationId &&
          members.has(report.childId) &&
          (beforeWeek === undefined || report.weekStart < beforeWeek),
      )
      .sort((left, right) => right.weekStart.localeCompare(left.weekStart));
    // The cursor is a week, so never split classmates from the same week across pages.
    const cutoff = reports[PAGE_SIZE - 1]?.weekStart;
    const page = reports
      .filter((item) => !cutoff || item.weekStart >= cutoff)
      .map((item) => (members.get(item.childId) ? item : { ...item, childLabel: "未披露昵称" }));
    const nextBefore = page.at(-1)?.weekStart;
    return {
      reports: page,
      hasMore: reports.length > page.length,
      ...(reports.length > page.length && nextBefore ? { nextBefore } : {}),
    };
  }

  async teacherSnapshot(
    actor: ActorContext,
    groupId: string,
    childId: string,
    weekStart: string,
  ): Promise<TeacherWeeklyReport> {
    const access = await new AccessPolicy(this.dependencies.repository).requireGroupAccess(
      actor,
      groupId,
    );
    if (shanghaiWeek(weekStart).weekStart !== weekStart)
      throw new DomainError("INVALID_INPUT", "请选择有效的周一起点");
    const membership = await this.dependencies.repository.query("childGroupMemberships", {
      groupId,
      organizationId: access.organizationId,
      childId,
      status: "ACTIVE",
    });
    if (!membership.length) throw new DomainError("FORBIDDEN", "该孩子当前不在此学习小组");
    const report = await this.dependencies.repository.read(
      "teacherWeeklyReports",
      `${groupId}:${actor.accountId}:${childId}:${weekStart}`,
    );
    if (!report) throw new DomainError("NOT_FOUND", "该周尚无可查看的学校任务周报");
    if (report.organizationId !== access.organizationId)
      throw new DomainError("FORBIDDEN", "无权查看该周学校任务周报");
    return membership.some((item) => item.disclosure.displayName)
      ? report
      : { ...report, childLabel: "未披露昵称" };
  }

  async generatePreviousWeekSnapshots(now = this.dependencies.clock.now()): Promise<void> {
    const currentWeek = shanghaiWeek(shanghaiDateAt(now)).weekStart;
    const weekStart = addCalendarDays(currentWeek, -7);
    const children = await this.dependencies.repository.query("children", { status: "ACTIVE" });
    for (const child of children) {
      if (shanghaiWeek(shanghaiDateAt(child.createdAt)).weekStart > weekStart) continue;
      await this.dependencies.repository.transaction(async (tx) => {
        const id = `${child.id}:${weekStart}`;
        if (await tx.read("weeklyReports", id)) return;
        await this.generateSnapshots(tx, child.id, weekStart, now);
      });
    }
  }

  private async generateSnapshots(
    tx: Transaction,
    childId: string,
    weekStart: string,
    now: string,
  ) {
    const child = await tx.read("children", childId);
    if (child?.status !== "ACTIVE") return;
    const memberships = await tx.query("childGroupMemberships", { childId, status: "ACTIVE" });
    const projections = new Map<string, TeacherWeeklyReport>();
    const assignments = await tx.query("taskAssignments", { childId });
    const ledgers = await tx.query("sunlightLedgers", { childId });
    const bounds = shanghaiWeek(weekStart);
    const trees = await tx.query("childTrees", { childId });
    const previous = await tx.read("weeklyReports", `${childId}:${addCalendarDays(weekStart, -7)}`);
    // A later mutation cannot prove the historical growth stage at the weekly boundary.
    const stateAt = async (boundary: string): Promise<WeeklyTreeState> => {
      const tree = trees.find(
        (t) => t.createdAt < boundary && (!t.harvestedAt || t.harvestedAt >= boundary),
      );
      if (!tree) return { available: true, currentTree: null, pendingSunlight: 0 };
      if (tree.updatedAt >= boundary) return { available: false };
      const catalog = await tx.read("treeCatalog", tree.catalogId);
      return catalog
        ? {
            available: true,
            currentTree: { ...tree, threshold: catalog.threshold },
            pendingSunlight: 0,
          }
        : { available: false };
    };
    const bySource = { family: emptyCounts(), teacher: emptyCounts() };
    const totals = emptyCounts();
    for (const assignment of assignments) {
      if (assignment.occurrenceDate < weekStart || assignment.occurrenceDate > bounds.weekEnd)
        continue;
      const task = await tx.read("tasks", assignment.taskId);
      if (!task) throw new DomainError("CONFLICT", "历史任务缺少来源记录");
      const source = task.source === "FAMILY" ? bySource.family : bySource.teacher;
      const result = await resultBucket(tx, assignment);
      source.total++;
      source[result]++;
      totals.total++;
      totals[result]++;
      if (
        task.sourceScope.kind !== "ORGANIZATION" ||
        !task.groupId ||
        task.groupId !== assignment.groupId ||
        task.sourceScope.organizationId !== assignment.organizationId
      )
        continue;
      const membership = memberships.find(
        (m) => m.groupId === task.groupId && m.organizationId === assignment.organizationId,
      );
      if (!membership) continue;
      const publisherAccountId = task.publisherAccountId;
      const id = `${membership.groupId}:${publisherAccountId}:${childId}:${weekStart}`;
      const projection = projections.get(id) ?? {
        id,
        childId,
        childLabel: membership.disclosure.displayName ? child.nickname : "未披露昵称",
        organizationId: membership.organizationId,
        groupId: membership.groupId,
        publisherAccountId,
        ...bounds,
        timeZone: "Asia/Shanghai" as const,
        counts: emptyCounts(),
        createdAt: now,
        updatedAt: now,
      };
      projection.counts.total++;
      projection.counts[result]++;
      projections.set(id, projection);
    }
    const inWeek = (instant: string) =>
      Date.parse(instant) >= Date.parse(bounds.startsAt) &&
      Date.parse(instant) < Date.parse(bounds.endsAt);
    const content = {
      childId,
      ...bounds,
      timeZone: "Asia/Shanghai" as const,
      totals,
      bySource,
      sunlight: ledgers
        .filter((item) => inWeek(item.createdAt))
        .reduce((sum, item) => sum + item.amount, 0),
      treeStart: previous?.treeEnd ?? (await stateAt(bounds.startsAt)),
      treeEnd: await stateAt(bounds.endsAt),
      harvests: trees.filter(
        (tree) => tree.status === "HARVESTED" && tree.harvestedAt && inWeek(tree.harvestedAt),
      ),
      tip:
        totals.total === 0
          ? "这一周没有安排任务，下一周从一件小事开始吧。"
          : totals.pending > 0
            ? "还有任务待完成或审核，可以一起回顾这一周的努力。"
            : "每一次尝试都值得被看见，按自己的节奏继续成长。",
      methodology,
    };
    const id = `${childId}:${weekStart}`;

    await tx.insert("weeklyReports", {
      id,
      ...content,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    });
    for (const report of projections.values()) await tx.insert("teacherWeeklyReports", report);
  }
}

function emptyCounts(): WeeklyCounts {
  return { total: 0, completed: 0, notCompleted: 0, pending: 0, cancelled: 0 };
}

async function resultBucket(
  tx: Transaction,
  assignment: TaskAssignment,
): Promise<Exclude<keyof WeeklyCounts, "total">> {
  const reviews = (await tx.query("reviewRecords", { assignmentId: assignment.id }))
    .filter((r) => r.decision !== "REVISION_REQUIRED")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (reviews[0]) return reviews[0].decision === "EXCUSED" ? "notCompleted" : "completed";
  if (assignment.taskState === "COMPLETED" || assignment.rewardState === "GRANTED")
    return "completed";
  if (["EXPIRED", "EXCUSED"].includes(assignment.taskState) || assignment.rewardState === "WAIVED")
    return "notCompleted";
  return assignment.taskState === "CANCELLED" ? "cancelled" : "pending";
}
