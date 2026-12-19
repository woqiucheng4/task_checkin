import { buildNavigation } from "../../../presentation/page-models.js";
import { navigate, replace } from "../../../services/page-runtime.js";
import { accountShell, command, showError } from "../../../services/session-runtime.js";
import {
  teacherGroups,
  teacherWorkspace,
  selectTeacherGroup,
} from "../../../services/teacher-runtime.js";
import type { PresentationService } from "../../../../src/application/presentation-service.js";

const GROUP_TYPES = [
  { value: "SCHOOL_CLASS", label: "学校班级" },
  { value: "TUTORING_CLASS", label: "辅导班" },
  { value: "INTEREST", label: "兴趣小组" },
  { value: "TEMPORARY", label: "临时共育组" },
];

async function load(page: MiniPageInstance) {
  const shell = typeof accountShell === "function" ? await accountShell() : undefined;
  const adminOrg = shell?.organizations?.find((org) => org.role === "ORGANIZATION_ADMIN");
  page.setData({
    canCreateGroup: Boolean(adminOrg),
    adminOrgId: adminOrg?.id || "",
    adminOrgName: adminOrg?.name || "",
  });
  const groups = await teacherGroups();
  page.setData({ groups });
  if (!groups.length) {
    page.setData({ selected: "", error: "" });
    return;
  }
  const view = await teacherWorkspace();
  const pending = await command<Awaited<ReturnType<PresentationService["groupJoinRequests"]>>>(
    "GET_GROUP_JOIN_REQUESTS",
    { groupId: view.group.id },
  );
  const submissions = await command<Awaited<ReturnType<PresentationService["groupSubmissions"]>>>(
    "GET_GROUP_SUBMISSIONS",
    { groupId: view.group.id },
  );
  page.setData({
    selected: view.group.id,
    groupName: view.group.name,
    organizationName: view.group.organizationName,
    memberCount: view.members.length,
    pendingCount: pending.length,
    reviewCount: submissions.filter(
      (row) => row.taskState === "SUBMITTED" && row.academicState === "PENDING",
    ).length,
    current: view.groupTree?.progress || 0,
    target: view.groupTree?.threshold || 0,
    error: "",
  });
}
Page({
  data: {
    navigation: buildNavigation("teacher", "groups"),
    groups: [],
    selected: "",
    groupName: "",
    organizationName: "",
    memberCount: 0,
    pendingCount: 0,
    reviewCount: 0,
    current: 0,
    target: 0,
    canCreateGroup: false,
    adminOrgId: "",
    adminOrgName: "",
    creatingGroup: false,
    newGroupName: "",
    groupTypes: GROUP_TYPES,
    groupTypeIndex: 0,
    working: false,
    error: "",
  },
  async onShow() {
    try {
      await load(this);
    } catch (error) {
      this.setData({ selected: "", error: error instanceof Error ? error.message : "加载失败" });
      showError(error);
    }
  },
  toggleCreateGroup() {
    this.setData({
      creatingGroup: !this.data.creatingGroup,
      newGroupName: "",
      groupTypeIndex: 0,
    });
  },
  editNewGroupName(event: { detail: { value?: string } }) {
    this.setData({ newGroupName: event.detail.value || "" });
  },
  editGroupType(event: { detail: { value: string } }) {
    const index = Number(event.detail.value);
    if (Number.isInteger(index) && index >= 0 && index < GROUP_TYPES.length) {
      this.setData({ groupTypeIndex: index });
    }
  },
  async createGroup() {
    if (this.data.working || !this.data.adminOrgId) return;
    const name = String(this.data.newGroupName || "").trim();
    if (!name) {
      wx.showToast({ icon: "none", title: "请填写分组名称" });
      return;
    }
    this.setData({ working: true });
    try {
      const type = GROUP_TYPES[Number(this.data.groupTypeIndex) || 0]?.value || "SCHOOL_CLASS";
      const created = await command<{ id: string }>("CREATE_GROUP", {
        organizationId: this.data.adminOrgId,
        name,
        type,
      });
      if (typeof accountShell === "function") await accountShell(true);
      if (created?.id) await selectTeacherGroup(created.id);
      this.setData({ creatingGroup: false, newGroupName: "", groupTypeIndex: 0 });
      await load(this);
      wx.showToast({ icon: "success", title: "分组已创建" });
    } catch (error) {
      showError(error);
    } finally {
      this.setData({ working: false });
    }
  },
  invite() {
    if (this.data.selected) navigate("/pages/teacher/members/index");
  },
  navigateTab(event: { detail: { path?: string } }) {
    if (event.detail.path) replace(event.detail.path);
  },
  openMembers() {
    if (this.data.selected) navigate("/pages/teacher/members/index");
  },
  openTree() {
    if (this.data.selected) navigate("/pages/teacher/group-tree/index");
  },
  async selectGroup(event: { currentTarget: { dataset: { id?: string } } }) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    try {
      await selectTeacherGroup(id);
      await load(this);
    } catch (error) {
      showError(error);
    }
  },
});
