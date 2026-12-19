import { buildNavigation } from "../../../presentation/page-models.js";
import { navigate, replace } from "../../../services/page-runtime.js";
import {
  accountShell,
  command,
  selectedFamily,
  showError,
} from "../../../services/session-runtime.js";
import { requestParentSubscription } from "../../../services/subscription.js";
import type { PresentationService } from "../../../../src/application/presentation-service.js";

const GRADES = [
  { value: 0, label: "暂不设置年级" },
  { value: 1, label: "一年级" },
  { value: 2, label: "二年级" },
  { value: 3, label: "三年级" },
  { value: 4, label: "四年级" },
  { value: 5, label: "五年级" },
  { value: 6, label: "六年级" },
];

async function load(page: MiniPageInstance) {
  const family = await selectedFamily();
  const view = await command<Awaited<ReturnType<PresentationService["familySettings"]>>>(
    "GET_FAMILY_SETTINGS",
    { familyId: family.id },
  );
  page.setData({
    familyId: family.id,
    familyName: view.name,
    childCount: view.childCount,
    children: family.children || [],
    memberCount: view.members.length,
    members: view.members.map((member) => ({
      ...member,
      label: member.role === "FAMILY_ADMIN" ? "家庭管理员" : "监护人",
    })),
    rewards: view.defaultRewards,
    isAdmin: view.role === "FAMILY_ADMIN",
    roleLabel: view.role === "FAMILY_ADMIN" ? "家庭管理员" : "监护人",
    notifications: wx.getStorageSync("task_checkin_notification_preference") === true,
  });
}

Page({
  data: {
    navigation: buildNavigation("parent", "profile"),
    notifications: false,
    familyId: "",
    familyName: "",
    childCount: 0,
    children: [],
    memberCount: 0,
    members: [],
    rewards: {},
    isAdmin: false,
    roleLabel: "",
    familyInviteCode: "",
    addingChild: false,
    childNickname: "",
    grades: GRADES,
    gradeIndex: 0,
    working: false,
  },
  async onShow() {
    try {
      await load(this);
    } catch (error) {
      showError(error);
    }
  },
  navigateTab(event: { readonly detail: { readonly path?: string } }) {
    const path = event.detail.path;
    if (path !== undefined) replace(path);
  },
  openGroups() {
    navigate("/pages/parent/groups/index");
  },
  openRoles() {
    navigate("/pages/shared/role-switcher/index");
  },
  async createFamilyInvite() {
    if (this.data.working) return;
    this.setData({ working: true });
    try {
      const family = await selectedFamily();
      const created = await command<{ code: string }>("CREATE_FAMILY_INVITATION", {
        familyId: family.id,
        expiresAt: new Date(Date.now() + 72 * 3600000).toISOString(),
        maxClaims: 5,
      });
      this.setData({ familyInviteCode: created.code });
      wx.showToast({ icon: "success", title: "家庭邀请已生成" });
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
    }
  },
  onShareAppMessage() {
    const code = String(this.data.familyInviteCode || "");
    if (code) {
      return {
        title: `邀请你加入「${this.data.familyName || "我们的家庭"}」，一起陪伴孩子成长`,
        path: `/pages/shared/invitation/index?kind=family&code=${encodeURIComponent(code)}`,
      };
    }
    return {
      title: "成长果园 · 每天一点成长",
      path: "/pages/bootstrap/index",
    };
  },
  toggleAddChild() {
    this.setData({
      addingChild: !this.data.addingChild,
      childNickname: "",
      gradeIndex: 0,
    });
  },
  editChildNickname(event: { readonly detail: { readonly value?: string } }) {
    this.setData({ childNickname: event.detail.value ?? "" });
  },
  editChildGrade(event: { readonly detail: { readonly value: string } }) {
    const index = Number(event.detail.value);
    if (Number.isInteger(index) && index >= 0 && index < GRADES.length) {
      this.setData({ gradeIndex: index });
    }
  },
  async addChild() {
    if (this.data.working) return;
    const nickname = String(this.data.childNickname || "").trim();
    if (!nickname) {
      wx.showToast({ icon: "none", title: "请填写孩子昵称" });
      return;
    }
    this.setData({ working: true });
    try {
      const family = await selectedFamily();
      const grade = GRADES[Number(this.data.gradeIndex) || 0]?.value || 0;
      await command("ADD_CHILD", {
        familyId: family.id,
        nickname,
        ...(grade > 0 ? { grade } : {}),
      });
      if (typeof accountShell === "function") await accountShell(true);
      this.setData({ addingChild: false, childNickname: "", gradeIndex: 0 });
      await load(this);
      wx.showToast({ icon: "success", title: "已添加孩子" });
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
    }
  },
  async toggleNotifications(event: { readonly detail: { readonly value: boolean } }) {
    const enabled = event.detail.value === true;
    if (!enabled) {
      this.setData({ notifications: false });
      wx.setStorageSync("task_checkin_notification_preference", false);
      return;
    }
    try {
      const outcome = await requestParentSubscription();
      const active = outcome.status !== "REJECTED";
      this.setData({ notifications: active });
      if (outcome.status === "UNCONFIGURED") {
        wx.showToast({ icon: "none", title: "偏好已保存，订阅模板上线后自动生效" });
      } else if (outcome.status === "ACCEPTED") {
        wx.showToast({ icon: "success", title: "已开启家长提醒" });
      } else {
        wx.showToast({ icon: "none", title: "未授予订阅消息权限" });
      }
    } catch (error) {
      this.setData({ notifications: false });
      showError(error);
    }
  },
  async requestExport() {
    if (this.data.working) return;
    this.setData({ working: true });
    try {
      await command("REQUEST_EXPORT", {
        kind: "FAMILY_DATA",
        tenantScope: { kind: "FAMILY", familyId: (await selectedFamily()).id },
      });
      wx.showToast({ icon: "success", title: "导出申请已提交" });
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
    }
  },
});
