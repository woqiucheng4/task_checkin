import type { WeeklyReport, WeeklyTreeState } from "../../src/domain/model.js";

export function weeklyTreeLabel(state: WeeklyTreeState): string {
  if (!state.available) return "历史阶段暂无记录";
  if (!state.currentTree) return `暂无当前果树 · 已保存 ${state.pendingSunlight} 点阳光`;
  const tree = state.currentTree;
  return `${tree.name || "小树"} · ${tree.stage} · ${tree.progress}/${tree.threshold ?? "未知"} 点阳光${tree.carryOver ? ` · 结转 ${tree.carryOver} 点` : ""}`;
}

export function weeklyDetailView(report: WeeklyReport) {
  return {
    report,
    treeStartLabel: weeklyTreeLabel(report.treeStart),
    treeEndLabel: weeklyTreeLabel(report.treeEnd),
    sourceRows: [
      { label: "家长任务", ...report.bySource.family },
      { label: "老师任务", ...report.bySource.teacher },
    ],
    harvestRows: report.harvests.map((tree) => ({
      id: tree.id,
      name: tree.name || "小树",
      date: tree.harvestedAt
        ? new Date(Date.parse(tree.harvestedAt) + 8 * 3600000).toISOString().slice(0, 10)
        : "日期暂无记录",
    })),
  };
}
