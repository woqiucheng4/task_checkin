import type { TaskCategory, TaskImportance } from "../../src/domain/model.js";

export interface HabitPackTask {
  readonly title: string;
  readonly description: string;
  readonly category: TaskCategory;
  readonly importance: TaskImportance;
  readonly estimatedMinutes: number;
}

export interface HabitPack {
  readonly id: string;
  readonly label: string;
  readonly subtitle: string;
  readonly tasks: readonly HabitPackTask[];
}

const LOWER_PACK: HabitPack = {
  id: "grade-1-2",
  label: "一二年级习惯包",
  subtitle: "放学自理 + 朗读 + 跳绳",
  tasks: [
    {
      title: "整理书包和书桌",
      description: "把课本和文具放回原位",
      category: "LIFE",
      importance: "REQUIRED",
      estimatedMinutes: 10,
    },
    {
      title: "大声朗读 15 分钟",
      description: "读课文或喜欢的绘本故事",
      category: "LANGUAGE",
      importance: "FOCUS",
      estimatedMinutes: 15,
    },
    {
      title: "跳绳 100 个",
      description: "放松眼睛，活动身体",
      category: "SPORT",
      importance: "REQUIRED",
      estimatedMinutes: 10,
    },
  ],
};

const MIDDLE_PACK: HabitPack = {
  id: "grade-3-4",
  label: "三四年级习惯包",
  subtitle: "错题订正 + 课外阅读 + 户外运动",
  tasks: [
    {
      title: "订正今日错题",
      description: "把作业里的错题弄懂并改对",
      category: "MATHEMATICS",
      importance: "FOCUS",
      estimatedMinutes: 20,
    },
    {
      title: "课外阅读 20 分钟",
      description: "安静阅读并记住一个有趣片段",
      category: "LANGUAGE",
      importance: "REQUIRED",
      estimatedMinutes: 20,
    },
    {
      title: "户外运动 30 分钟",
      description: "跑步、骑车或球类运动",
      category: "SPORT",
      importance: "REQUIRED",
      estimatedMinutes: 30,
    },
  ],
};

const UPPER_PACK: HabitPack = {
  id: "grade-5-6",
  label: "五六年级习惯包",
  subtitle: "预习 + 英语听读 + 整理房间",
  tasks: [
    {
      title: "预习明日新课",
      description: "标出看不懂的地方带到课堂",
      category: "SCIENCE",
      importance: "FOCUS",
      estimatedMinutes: 20,
    },
    {
      title: "英语听读 15 分钟",
      description: "跟读课文或单词音频",
      category: "ENGLISH",
      importance: "REQUIRED",
      estimatedMinutes: 15,
    },
    {
      title: "整理自己房间",
      description: "收纳桌面和衣物",
      category: "LIFE",
      importance: "REQUIRED",
      estimatedMinutes: 15,
    },
  ],
};

export const HABIT_PACKS: readonly HabitPack[] = [LOWER_PACK, MIDDLE_PACK, UPPER_PACK];

export function recommendHabitPack(grade?: number): HabitPack {
  if (grade !== undefined && grade >= 5) return UPPER_PACK;
  if (grade !== undefined && grade >= 3) return MIDDLE_PACK;
  return LOWER_PACK;
}
