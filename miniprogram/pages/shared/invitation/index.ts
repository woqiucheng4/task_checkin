import {
  accountShell,
  command,
  selectedFamily,
  showError,
} from "../../../services/session-runtime.js";
import type { InvitationService } from "../../../../src/application/invitation-service.js";

function isFamilyInvite(kind: string, code: string): boolean {
  return kind === "family" || code.startsWith("fam_invite");
}

async function preview(page: MiniPageInstance) {
  const code = String(page.data.code || "").trim();
  const familyMode = isFamilyInvite(String(page.data.kind || ""), code);
  if (!code) {
    wx.showToast({ icon: "none", title: "请输入邀请码" });
    return;
  }
  if (!familyMode) {
    const childId = String(page.data.childId || "");
    if (!page.data.childValid || !childId) {
      page.setData({ ready: false, consent: false, error: "请从家长分组页选择孩子后再核验邀请码" });
      return;
    }
  }
  page.setData({ working: true, ready: false, consent: false, error: "", familyMode });
  try {
    if (familyMode) {
      if (typeof accountShell === "function") await accountShell();
      const result = await command<
        Awaited<ReturnType<InvitationService["previewFamilyInvitation"]>>
      >("PREVIEW_FAMILY_INVITATION", { code });
      page.setData({
        code,
        familyName: result.familyName,
        childCount: result.childCount,
        disclosureNote: result.disclosureNote,
        expiresAt: result.expiresAt,
        ready: true,
      });
    } else {
      const childId = String(page.data.childId || "");
      const result = await command<Awaited<ReturnType<InvitationService["preview"]>>>(
        "PREVIEW_GROUP_INVITATION",
        { code, childId },
      );
      page.setData({
        code,
        groupName: result.groupName,
        organizationName: result.organizationName,
        expiresAt: result.expiresAt,
        ready: true,
      });
    }
  } catch (error) {
    page.setData({ error: error instanceof Error ? error.message : "邀请核验失败" });
    showError(error);
  } finally {
    page.setData({ working: false });
  }
}
Page({
  data: {
    kind: "group",
    familyMode: false,
    code: "",
    ready: false,
    consent: false,
    working: false,
    groupName: "",
    organizationName: "",
    familyName: "",
    childCount: 0,
    disclosureNote: "",
    expiresAt: "",
    nickname: "",
    childId: "",
    childValid: false,
    pendingApproval: false,
    error: "",
  },
  async onLoad(query: { code?: string; childId?: string; kind?: string }) {
    const kind = query.kind === "family" ? "family" : "group";
    const decodedCode = query.code ? decodeURIComponent(query.code) : "";
    const familyMode = isFamilyInvite(kind, decodedCode);
    this.setData({ kind, familyMode });
    try {
      if (familyMode) {
        if (decodedCode) {
          this.setData({ code: decodedCode });
          await preview(this);
        } else if (typeof accountShell === "function") {
          await accountShell();
        }
        return;
      }
      const family = await selectedFamily();
      const child = family.children.find((item) => item.id === query.childId);
      if (!child) {
        this.setData({
          childValid: false,
          error: "未找到可申请入组的孩子，请从家长分组页重新选择",
        });
        return;
      }
      this.setData({ childId: child.id, childValid: true, nickname: child.nickname });
      if (decodedCode) {
        this.setData({ code: decodedCode });
        await preview(this);
      }
    } catch (error) {
      showError(error);
    }
  },
  editCode(event: { detail: { value?: string } }) {
    this.setData({
      code: event.detail.value || "",
      ready: false,
      consent: false,
      pendingApproval: false,
    });
  },
  editConsent(event: { detail: { value: readonly string[] } }) {
    this.setData({ consent: event.detail.value.includes("agree") });
  },
  async preview() {
    if (!this.data.working) await preview(this);
  },
  async confirmJoin() {
    if (this.data.working || !this.data.ready || !this.data.consent) return;
    if (this.data.familyMode) {
      this.setData({ working: true });
      try {
        await command("CLAIM_FAMILY_INVITATION", { code: this.data.code });
        if (typeof accountShell === "function") await accountShell(true);
        wx.showToast({ icon: "success", title: "已加入家庭" });
        wx.redirectTo({ url: "/pages/parent/home/index" });
      } catch (error) {
        showError(error);
      } finally {
        this.setData({ working: false });
      }
      return;
    }
    if (!this.data.childValid || !this.data.childId) return;
    this.setData({ working: true });
    try {
      await command("CLAIM_INVITATION", {
        childId: this.data.childId,
        code: this.data.code,
        disclosure: { avatar: false, displayName: true, grade: true },
      });
      this.setData({ pendingApproval: true, ready: false, consent: false });
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
    }
  },
});
