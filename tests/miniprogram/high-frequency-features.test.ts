import { afterEach, beforeEach, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
  accountShell: vi.fn(),
  childClient: { execute: vi.fn() },
  command: vi.fn(),
  dashboard: vi.fn(),
  selectedChild: vi.fn(),
  selectedFamily: vi.fn(),
  showError: vi.fn(),
  today: () => "2026-09-07",
}));

const teacher = vi.hoisted(() => ({
  selectedTeacherGroup: vi.fn(),
  teacherGroups: vi.fn(),
  selectTeacherGroup: vi.fn(),
  teacherWorkspace: vi.fn(),
}));

const pageRuntime = vi.hoisted(() => ({
  navigate: vi.fn(),
  replace: vi.fn(),
  coreApiClient: { execute: vi.fn() },
}));

vi.mock("../../miniprogram/services/session-runtime.js", () => session);
vi.mock("../../miniprogram/services/teacher-runtime.js", () => teacher);
vi.mock("../../miniprogram/services/page-runtime.js", () => pageRuntime);

beforeEach(() => {
  vi.clearAllMocks();
  session.selectedChild.mockResolvedValue("child-real");
  session.selectedFamily.mockResolvedValue({
    id: "family-real",
    name: "真实家庭",
    children: [{ id: "child-real", nickname: "小新", grade: 2 }],
  });
  session.accountShell.mockResolvedValue({
    families: [
      { id: "family-real", name: "真实家庭", children: [{ id: "child-real", nickname: "小新" }] },
    ],
    organizations: [
      { id: "org-real", name: "真实学校", type: "SCHOOL", role: "ORGANIZATION_ADMIN" },
    ],
    groups: [
      {
        id: "group-real",
        name: "真实班级",
        organizationId: "org-real",
        organizationName: "真实学校",
        role: "ORGANIZATION_ADMIN",
      },
    ],
  });
  session.dashboard.mockResolvedValue({
    selectedChild: { id: "child-real", nickname: "小新", grade: 2 },
    family: { id: "family-real", name: "真实家庭" },
    groups: [],
    currentTree: {
      id: "tree-real",
      name: "小苹果",
      progress: 4,
      threshold: 6,
      status: "GROWING",
      stage: "幼果",
    },
  });
  teacher.teacherGroups.mockResolvedValue([{ id: "group-real", name: "真实班级" }]);
  teacher.selectedTeacherGroup.mockResolvedValue({
    id: "group-real",
    name: "真实班级",
    organizationName: "真实学校",
    role: "ORGANIZATION_ADMIN",
  });
  teacher.teacherWorkspace.mockResolvedValue({
    group: { id: "group-real", name: "真实班级", organizationName: "真实学校" },
    members: [],
    tasks: [],
    groupTree: undefined,
  });
  pageRuntime.coreApiClient.execute.mockResolvedValue({ ok: true, data: { id: "task-created" } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function loadPage<T extends Record<string, unknown>>(path: string) {
  let definition: (T & { data: Record<string, unknown> }) | undefined;
  vi.stubGlobal("Page", (value: T & { data: Record<string, unknown> }) => {
    definition = value;
  });
  const wxMock = {
    showToast: vi.fn(),
    navigateBack: vi.fn(),
    redirectTo: vi.fn(),
    getStorageSync: () => undefined,
    setStorageSync: vi.fn(),
  };
  vi.stubGlobal("wx", wxMock);
  await import(path);
  if (!definition) throw new Error(`Page not registered for ${path}`);
  const page = {
    ...definition,
    data: { ...definition.data },
    setData(value: object) {
      Object.assign(this.data, value);
    },
  };
  return { page, wxMock };
}

it("requires parental gate verification when switching from child to adult role", async () => {
  const { page, wxMock } = await loadPage<{
    onLoad(this: MiniPageInstance, query?: { from?: string }): void;
    choose(
      this: MiniPageInstance,
      event: { currentTarget: { dataset: { path?: string; adult?: boolean; label?: string } } },
    ): void;
    editGateAnswer(this: MiniPageInstance, event: { detail: { value?: string } }): void;
    confirmGate(this: MiniPageInstance): void;
  }>("../../miniprogram/pages/shared/role-switcher/index.js");

  page.onLoad({ from: "child" });
  page.choose({
    currentTarget: { dataset: { path: "/pages/parent/home/index", adult: true, label: "家长" } },
  });
  expect(page.data.gateOpen).toBe(true);
  expect(wxMock.redirectTo).not.toHaveBeenCalled();

  page.editGateAnswer({ detail: { value: "0" } });
  page.confirmGate();
  expect(page.data.gateError).toBeTruthy();
  expect(wxMock.redirectTo).not.toHaveBeenCalled();

  const expected = String(page.data.gateExpected);
  page.editGateAnswer({ detail: { value: expected } });
  page.confirmGate();
  expect(page.data.gateOpen).toBe(false);
  expect(wxMock.redirectTo).toHaveBeenCalledWith({ url: "/pages/parent/home/index" });
});

it("allows parents to add another child in family settings", async () => {
  session.command.mockImplementation(async (action: string) => {
    if (action === "GET_FAMILY_SETTINGS") {
      return {
        id: "family-real",
        name: "真实家庭",
        role: "FAMILY_ADMIN",
        childCount: 2,
        members: [{ id: "m1", role: "FAMILY_ADMIN", isSelf: true }],
        defaultRewards: { ordinary: 2, focus: 3, challenge: 1, revision: 1 },
      };
    }
    return { id: "child-2" };
  });

  const { page } = await loadPage<{
    toggleAddChild(this: MiniPageInstance): void;
    editChildNickname(this: MiniPageInstance, event: { detail: { value?: string } }): void;
    editChildGrade(this: MiniPageInstance, event: { detail: { value: string } }): void;
    addChild(this: MiniPageInstance): Promise<void>;
  }>("../../miniprogram/pages/parent/profile/index.js");

  page.toggleAddChild();
  page.editChildNickname({ detail: { value: "二宝" } });
  page.editChildGrade({ detail: { value: "1" } });
  await page.addChild();

  expect(session.command).toHaveBeenCalledWith("ADD_CHILD", {
    familyId: "family-real",
    nickname: "二宝",
    grade: 1,
  });
  expect(session.accountShell).toHaveBeenCalledWith(true);
  expect(page.data.addingChild).toBe(false);
});

it("publishes recurring weekly family tasks with category, description and importance", async () => {
  const { page } = await loadPage<{
    editTitle(this: MiniPageInstance, event: { detail: { value?: string } }): void;
    editDescription(this: MiniPageInstance, event: { detail: { value?: string } }): void;
    editCategory(this: MiniPageInstance, event: { detail: { value: string } }): void;
    chooseImportance(
      this: MiniPageInstance,
      event: { currentTarget: { dataset: { value?: string } } },
    ): void;
    chooseScheduleKind(
      this: MiniPageInstance,
      event: { currentTarget: { dataset: { kind?: string } } },
    ): void;
    toggleWeekday(
      this: MiniPageInstance,
      event: { currentTarget: { dataset: { day?: number } } },
    ): void;
    publish(this: MiniPageInstance): Promise<void>;
  }>("../../miniprogram/pages/parent/task-editor/index.js");

  page.editTitle({ detail: { value: "跳绳打卡" } });
  page.editDescription({ detail: { value: "每天跳绳 200 个" } });
  page.editCategory({ detail: { value: "6" } });
  page.chooseImportance({ currentTarget: { dataset: { value: "FOCUS" } } });
  page.chooseScheduleKind({ currentTarget: { dataset: { kind: "WEEKLY" } } });
  page.toggleWeekday({ currentTarget: { dataset: { day: 3 } } });
  await page.publish();

  expect(pageRuntime.coreApiClient.execute).toHaveBeenCalledWith(
    "PUBLISH_FAMILY_TASK",
    expect.objectContaining({
      category: "SPORT",
      description: "每天跳绳 200 个",
      importance: "FOCUS",
      schedule: expect.objectContaining({ kind: "WEEKLY", startDate: "2026-09-07" }),
      title: "跳绳打卡",
    }),
  );
});

it("allows parents to excuse or cancel a pending family task from review detail", async () => {
  session.command.mockImplementation(async (action: string) => {
    if (action === "GET_ASSIGNMENT_DETAIL") {
      return {
        taskId: "task-pending",
        title: "整理房间",
        description: "把书桌收拾整齐",
        childLabel: "小新",
        source: "FAMILY",
        taskState: "PENDING",
        academicState: "NOT_REQUIRED",
        rewardState: "NONE",
      };
    }
    return { id: "ok" };
  });

  const { page } = await loadPage<{
    onLoad(this: MiniPageInstance, query: { id?: string }): Promise<void>;
    excuse(this: MiniPageInstance): Promise<void>;
    cancelTask(this: MiniPageInstance): Promise<void>;
  }>("../../miniprogram/pages/parent/review-detail/index.js");

  await page.onLoad({ id: "assignment-pending" });
  expect(page.data).toMatchObject({
    canExcuse: true,
    canCancel: true,
    taskId: "task-pending",
    stateLabel: "待提交",
  });

  await page.excuse();
  expect(session.command).toHaveBeenCalledWith("MARK_TASK_EXCUSED", {
    assignmentId: "assignment-pending",
  });

  await page.cancelTask();
  expect(session.command).toHaveBeenCalledWith("CANCEL_TASK", { taskId: "task-pending" });
});

it("allows parents to edit and archive wishes", async () => {
  session.command.mockImplementation(async (action: string) => {
    if (action === "GET_FAMILY_WISHES") {
      return {
        wishes: [{ id: "wish-1", title: "周末露营", status: "ACTIVE" }],
        links: [],
        fruits: [],
      };
    }
    return { id: "wish-1" };
  });

  const { page } = await loadPage<{
    beginEdit(
      this: MiniPageInstance,
      event: { currentTarget: { dataset: { id?: string; title?: string } } },
    ): void;
    editWishTitle(this: MiniPageInstance, event: { detail: { value?: string } }): void;
    saveEdit(this: MiniPageInstance): Promise<void>;
    archive(
      this: MiniPageInstance,
      event: { currentTarget: { dataset: { id?: string } } },
    ): Promise<void>;
  }>("../../miniprogram/pages/parent/wishes/index.js");

  page.beginEdit({ currentTarget: { dataset: { id: "wish-1", title: "周末露营" } } });
  page.editWishTitle({ detail: { value: "周末去动物园" } });
  await page.saveEdit();
  expect(session.command).toHaveBeenCalledWith("UPDATE_WISH", {
    wishId: "wish-1",
    title: "周末去动物园",
  });

  await page.archive({ currentTarget: { dataset: { id: "wish-1" } } });
  expect(session.command).toHaveBeenCalledWith("ARCHIVE_WISH", { wishId: "wish-1" });
});

it("allows child to rename their current tree in orchard", async () => {
  session.command.mockImplementation(async (action: string) => {
    if (action === "GET_CHILD_ORCHARD") {
      return {
        currentTree: { id: "tree-real", progress: 4, status: "GROWING", stage: "幼果" },
        fruits: [],
      };
    }
    return { id: "tree-real", name: "闪亮苹果树" };
  });

  const { page } = await loadPage<{
    onShow(this: MiniPageInstance): Promise<void>;
    beginRename(this: MiniPageInstance): void;
    editRename(this: MiniPageInstance, event: { detail: { value?: string } }): void;
    saveRename(this: MiniPageInstance): Promise<void>;
  }>("../../miniprogram/pages/child/orchard/index.js");

  await page.onShow();
  expect(page.data.asset).toBe("/assets/orchard/apple-reference-lv1-cutout.png");
  expect(page.data.densityClass).toBe("density--lower");
  page.beginRename();
  page.editRename({ detail: { value: "闪亮苹果树" } });
  await page.saveRename();

  expect(session.command).toHaveBeenCalledWith(
    "RENAME_TREE",
    { treeId: "tree-real", name: "闪亮苹果树" },
    { mode: "CHILD", childId: "child-real" },
  );
});

it("allows organization admin to create a new group in teacher groups page", async () => {
  session.command.mockImplementation(async (action: string) => {
    if (action === "GET_GROUP_JOIN_REQUESTS") return [];
    if (action === "GET_GROUP_SUBMISSIONS") return [];
    if (action === "CREATE_GROUP") return { id: "group-new" };
    return {};
  });

  const { page } = await loadPage<{
    onShow(this: MiniPageInstance): Promise<void>;
    toggleCreateGroup(this: MiniPageInstance): void;
    editNewGroupName(this: MiniPageInstance, event: { detail: { value?: string } }): void;
    createGroup(this: MiniPageInstance): Promise<void>;
  }>("../../miniprogram/pages/teacher/groups/index.js");

  await page.onShow();
  expect(page.data.canCreateGroup).toBe(true);

  page.toggleCreateGroup();
  page.editNewGroupName({ detail: { value: "三年级二班" } });
  await page.createGroup();

  expect(session.command).toHaveBeenCalledWith("CREATE_GROUP", {
    organizationId: "org-real",
    name: "三年级二班",
    type: "SCHOOL_CLASS",
  });
  expect(teacher.selectTeacherGroup).toHaveBeenCalledWith("group-new");
});
