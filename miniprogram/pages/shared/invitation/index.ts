import {
  accountShell,
  command,
  selectedChild,
  selectedFamily,
  showError,
} from "../../../services/session-runtime.js";
import type { InvitationService } from "../../../../src/application/invitation-service.js";

function isFamilyInvite(kind: string, code: string): boolean {
  return kind === "family" || code.startsWith("fam_invite");
}

async function preview(page: MiniPageInstance) {
  const code = String(page.data.code || "").trim();
  if (!code) {
    wx.showToast({ icon: "none", title: "请输入邀请码" });
    return;
  }
  const familyMode = isFamilyInvite(String(page.data.kind || ""), code);
  page.setData({ working: true, ready: false, consent: false, error: "", familyMode });
  try {
    if (familyMode) {
      const result = await command<
        Awaited<ReturnType<InvitationService["previewFamilyInvitation"]>>
      >("PREVIEW_FAMILY_INVITATION", { code });
      page.setData({
        code,
        familyName: result.familyName,
        childCount: result.childCount,
        disclosureNote: result.disclosureNote,
        ready: true,
      });
    } else {
      const result = await command<Awaited<ReturnType<InvitationService["preview"]>>>(
        "PREVIEW_GROUP_INVITATION",
        { code },
      );
      page.setData({
        code,
        groupName: result.groupName,
        organizationName: result.organizationName,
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
    nickname: "",
    error: "",
  },
  async onLoad(query: { code?: string; kind?: string }) {
    const kind = query.kind === "family" ? "family" : "group";
    const decodedCode = query.code ? decodeURIComponent(query.code) : "";
    const familyMode = isFamilyInvite(kind, decodedCode);
    this.setData({ kind, familyMode });
    try {
      if (!familyMode) {
        const childId = await selectedChild();
        const family = await selectedFamily();
        this.setData({ nickname: family.children.find((c) => c.id === childId)?.nickname || "" });
      }
      if (decodedCode) {
        this.setData({ code: decodedCode });
        await preview(this);
      }
    } catch (error) {
      showError(error);
    }
  },
  editCode(event: { detail: { value?: string } }) {
    this.setData({ code: event.detail.value || "", ready: false, consent: false });
  },
  editConsent(event: { detail: { value: readonly string[] } }) {
    this.setData({ consent: event.detail.value.includes("agree") });
  },
  async preview() {
    if (!this.data.working) await preview(this);
  },
  async confirmJoin() {
    if (this.data.working || !this.data.ready || !this.data.consent) return;
    this.setData({ working: true });
    try {
      if (this.data.familyMode) {
        await command("CLAIM_FAMILY_INVITATION", { code: this.data.code });
        if (typeof accountShell === "function") await accountShell(true);
        wx.showToast({ icon: "success", title: "已加入家庭" });
        wx.redirectTo({ url: "/pages/parent/home/index" });
      } else {
        await command("CLAIM_INVITATION", {
          childId: await selectedChild(),
          code: this.data.code,
          disclosure: { avatar: false, displayName: true, grade: true },
        });
        wx.showToast({ icon: "success", title: "申请已提交，等待审核" });
        wx.redirectTo({ url: "/pages/parent/groups/index" });
      }
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
    }
  },
});
