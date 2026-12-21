import { buildNavigation } from "../../../presentation/page-models.js";
import { navigate, replace } from "../../../services/page-runtime.js";
import {
  accountShell,
  command,
  selectedFamily,
  showError,
} from "../../../services/session-runtime.js";
import { requestParentSubscription } from "../../../services/subscription.js";
import { uploadAccountAvatar } from "../../../services/upload-account-avatar.js";
import type { PresentationService } from "../../../../src/application/presentation-service.js";

const PENDING_ADD_CHILD_KEY = "task_checkin_pending_add_child_v1";

type PendingAddChild = {
  readonly familyId: string;
  readonly nickname: string;
  readonly requestId: string;
};

Page({
  data: {
    navigation: buildNavigation("parent", "profile"),
    notifications: false,
    loading: true,
    familyId: "",
    familyName: "",
    childNickname: "",
    addingChild: false,
    createdChildId: "",
    childNotice: "",
    childCount: 0,
    memberCount: 0,
    members: [],
    rewards: {},
    isAdmin: false,
    roleLabel: "",
    familyInviteCode: "",
    creatingInvite: false,
    accountNickname: "",
    accountAvatarUrl: "",
    pendingAccountAvatarUrl: "",
    savingAccountProfile: false,
  },
  async onShow() {
    this.setData({ loading: true, familyId: "" });
    try {
      const [family, shell] = await Promise.all([selectedFamily(), accountShell(true)]);
      const [view, avatar] = await Promise.all([
        command<Awaited<ReturnType<PresentationService["familySettings"]>>>("GET_FAMILY_SETTINGS", {
          familyId: family.id,
        }),
        shell.account.avatarAssetId
          ? command<{ downloadUrl?: string }>("READ_MEDIA_ASSET", {
              assetId: shell.account.avatarAssetId,
            })
          : Promise.resolve<{ downloadUrl?: string }>({}),
      ]);
      this.setData({
        familyId: family.id,
        familyName: view.name,
        childCount: view.childCount,
        memberCount: view.members.length,
        members: view.members.map((member) => ({
          ...member,
          label: member.role === "FAMILY_ADMIN" ? "家庭管理员" : "监护人",
        })),
        rewards: view.defaultRewards,
        isAdmin: view.role === "FAMILY_ADMIN",
        roleLabel: view.role === "FAMILY_ADMIN" ? "家庭管理员" : "监护人",
        accountNickname: shell.account.displayName || "",
        accountAvatarUrl: avatar.downloadUrl || "",
        pendingAccountAvatarUrl: "",
        notifications: wx.getStorageSync("task_checkin_notification_preference") === true,
      });
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ loading: false });
    }
  },
  editChildNickname(event: { detail: { value: string } }) {
    this.setData({ childNickname: event.detail.value });
  },
  editAccountNickname(event: { detail: { value: string } }) {
    this.setData({ accountNickname: event.detail.value });
  },
  chooseAccountAvatar(event: { detail: { avatarUrl?: string } }) {
    const avatarUrl = String(event.detail.avatarUrl || "");
    if (avatarUrl)
      this.setData({ accountAvatarUrl: avatarUrl, pendingAccountAvatarUrl: avatarUrl });
  },
  async saveAccountProfile() {
    if (this.data.savingAccountProfile) return;
    const displayName = String(this.data.accountNickname || "").trim();
    const avatarUrl = String(this.data.pendingAccountAvatarUrl || "");
    if (!displayName && !avatarUrl) return showError(new Error("请填写昵称或选择头像"));
    this.setData({ savingAccountProfile: true });
    try {
      const avatarAssetId = avatarUrl ? await uploadAccountAvatar(avatarUrl) : undefined;
      await command("UPDATE_ACCOUNT_PROFILE", {
        ...(displayName ? { displayName } : {}),
        ...(avatarAssetId ? { avatarAssetId } : {}),
      });
      await accountShell(true);
      this.setData({ accountNickname: displayName, pendingAccountAvatarUrl: "" });
      wx.showToast({ icon: "success", title: "账号资料已保存" });
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ savingAccountProfile: false });
    }
  },
  async addChild() {
    if (this.data.loading || this.data.addingChild || !this.data.familyId) return;
    const nickname = String(this.data.childNickname).trim();
    if (!this.data.createdChildId && !nickname) return showError(new Error("请填写孩子昵称"));
    this.setData({ addingChild: true, childNotice: "" });
    try {
      if (!this.data.createdChildId) {
        const pending = readPendingAddChild();
        if (pending && (pending.familyId !== this.data.familyId || pending.nickname !== nickname)) {
          throw new Error("上次添加孩子请求尚未确认，请使用原昵称重试");
        }
        const requestId = pending?.requestId || createRequestId();
        if (!pending) {
          wx.setStorageSync(PENDING_ADD_CHILD_KEY, {
            familyId: String(this.data.familyId),
            nickname,
            requestId,
          } satisfies PendingAddChild);
        }
        const child = await command<{ id: string }>(
          "ADD_CHILD",
          {
            familyId: String(this.data.familyId),
            nickname,
          },
          undefined,
          requestId,
        );
        this.setData({ createdChildId: child.id, childNickname: "" });
      }
      await accountShell(true);
      wx.setStorageSync(PENDING_ADD_CHILD_KEY, {});
      this.setData({ createdChildId: "" });
      replace("/pages/parent/home/index");
    } catch (error) {
      this.setData({
        childNotice: this.data.createdChildId
          ? "孩子已添加，刷新后即可在首页选择"
          : error instanceof Error
            ? error.message
            : "添加失败，请重试",
      });
      showError(error);
    } finally {
      this.setData({ addingChild: false });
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
    if (this.data.creatingInvite || !this.data.familyId) return;
    this.setData({ creatingInvite: true });
    try {
      const created = await command<{ code: string }>("CREATE_FAMILY_INVITATION", {
        familyId: String(this.data.familyId),
        expiresAt: new Date(Date.now() + 72 * 3600000).toISOString(),
        maxClaims: 5,
      });
      this.setData({ familyInviteCode: created.code });
      wx.showToast({ icon: "success", title: "家庭邀请已生成" });
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ creatingInvite: false });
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
});

function readPendingAddChild(): PendingAddChild | undefined {
  const value = wx.getStorageSync(PENDING_ADD_CHILD_KEY) as Partial<PendingAddChild> | undefined;
  if (
    typeof value?.familyId !== "string" ||
    typeof value.nickname !== "string" ||
    typeof value.requestId !== "string" ||
    !value.familyId ||
    !value.nickname ||
    !value.requestId
  ) {
    return undefined;
  }
  return value as PendingAddChild;
}

function createRequestId(): string {
  return globalThis.crypto?.randomUUID?.() || `add-child-${Date.now()}-${Math.random()}`;
}
