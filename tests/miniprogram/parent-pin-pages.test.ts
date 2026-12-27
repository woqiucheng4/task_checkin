import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  childId: "child",
  execute: vi.fn(),
  command: vi.fn(),
  showError: vi.fn(),
}));
vi.mock("../../miniprogram/services/session-runtime.js", () => ({
  dashboard: async () => ({
    children: [{ id: mocks.childId, nickname: "小树" }],
    selectedChild: { id: mocks.childId, nickname: "小树" },
    selectionRequired: !mocks.childId,
  }),
  selectedChild: async () => mocks.childId,
  selectChild: async (id: string) => {
    mocks.childId = id;
    (await import("../../miniprogram/services/parent-pin-session.js")).clearParentPin();
  },
  command: mocks.command,
  showError: mocks.showError,
}));
vi.mock("../../miniprogram/services/page-runtime.js", () => ({
  navigate: vi.fn(),
  replace: vi.fn(),
  coreApiClient: { execute: mocks.execute },
}));
interface Definition extends MiniPageInstance {
  data: Record<string, unknown>;
  properties: Record<string, unknown>;
  methods: Record<string, unknown>;
  triggerEvent: ReturnType<typeof vi.fn>;
  onShow(): Promise<void>;
  onLoad(query: { id: string }): Promise<void>;
  onHide(): void;
  open(event: { currentTarget: { dataset: { id: string } } }): void;
  back(): void;
  submit(): Promise<void>;
  savedRecovery(): void;
  unlocked(): Promise<void>;
  approveBatch(): Promise<void>;
}
async function page(name: string) {
  let definition: Partial<Definition> = {};
  vi.stubGlobal("Page", (input: Definition) => {
    definition = input;
  });
  await import(`../../miniprogram/pages/parent/${name}/index.ts`);
  return {
    ...definition,
    data: { ...definition.data },
    setData(value: object) {
      Object.assign(this.data, value);
    },
  } as Definition;
}
async function unlock() {
  const pin = await import("../../miniprogram/services/parent-pin-session.js");
  pin.saveParentPin(
    "child",
    { token: "page-token", expiresAt: new Date(Date.now() + 300000).toISOString() },
    pin.pinGeneration(),
  );
  return pin;
}
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.childId = "child";
  vi.stubGlobal("wx", {
    navigateTo: vi.fn(),
    navigateBack: vi.fn(),
    showToast: vi.fn(),
    login: vi.fn(({ success }) => success({ code: "fresh-code" })),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("component wraps callback wx.login, waits for recovery save, and ignores verification finishing after exit", async () => {
  let definition: Partial<Definition> = {};
  vi.stubGlobal("Component", (value: Definition) => {
    definition = value;
  });
  await import("../../miniprogram/components/parent-pin/index.js");
  const component = {
    ...definition.methods,
    data: {
      ...definition.data,
      loading: false,
      mode: "CHANGE",
      pin: "654321",
      confirmPin: "654321",
      oldPin: "123456",
    },
    properties: { childId: "child", settings: true },
    setData(this: MiniPageInstance, value: object) {
      Object.assign(this.data, value);
    },
    triggerEvent: vi.fn(),
  } as unknown as Definition;
  mocks.command.mockResolvedValue({
    token: "new-token",
    expiresAt: new Date(Date.now() + 300000).toISOString(),
    recoveryCode: "save-once",
  });
  await component.submit();
  expect(mocks.command).toHaveBeenCalledWith("CHANGE_PARENT_PIN", {
    childId: "child",
    pin: "654321",
    oldPin: "123456",
    loginCode: "fresh-code",
  });
  expect(component.triggerEvent).not.toHaveBeenCalled();
  expect(component.data.recoveryCode).toBe("save-once");
  component.savedRecovery();
  expect(component.triggerEvent).toHaveBeenCalledWith("unlocked");
  component.setData({ mode: "VERIFY", pin: "654321", working: false });
  let resolve!: (value: unknown) => void;
  mocks.command.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const pending = component.submit();
  await vi.waitFor(() => expect(resolve).toBeTypeOf("function"));
  const pin = await import("../../miniprogram/services/parent-pin-session.js");
  pin.clearParentPin();
  resolve({ token: "late-token", expiresAt: new Date(Date.now() + 300000).toISOString() });
  await pending;
  expect(pin.parentPinToken("child")).toBe("");
  expect(component.triggerEvent).toHaveBeenCalledTimes(1);
});

it("application background clears authorization before any later page resumes", async () => {
  const pin = await unlock();
  let app: { onHide(): void } | undefined;
  vi.stubGlobal("App", (value: { onHide(): void }) => {
    app = value;
  });
  await import("../../miniprogram/app.js");
  if (!app) throw new Error("App not registered");
  app.onHide();
  expect(pin.parentPinToken("child")).toBe("");
});

it("refreshes the queue after unlock and protects both detail and batch approvals", async () => {
  const list = await page("reviews");
  mocks.execute
    .mockResolvedValueOnce({ ok: false, error: { code: "PIN_REQUIRED", message: "验证" } })
    .mockResolvedValueOnce({
      ok: true,
      data: {
        items: [{ assignmentId: "a", source: "FAMILY", submissionMode: "CONFIRM", mediaCount: 0 }],
      },
    })
    .mockResolvedValueOnce({ ok: true, data: { taskState: "SUBMITTED", source: "FAMILY" } })
    .mockResolvedValueOnce({ ok: false, error: { code: "PIN_EXPIRED", message: "过期" } });
  await list.onShow();
  expect(list.data.pinRequired).toBe(true);
  const pin = await unlock();
  await list.unlocked();
  expect(list.data.batchEligibleIds).toEqual(["a"]);
  const detail = await page("review-detail");
  await detail.onLoad({ id: "a" });
  expect(detail.data.canReview).toBe(true);
  await list.approveBatch();
  expect(list.data.pinRequired).toBe(true);
  expect(pin.parentPinToken("child")).toBe("");
  expect(
    mocks.execute.mock.calls.slice(1).map(([action, payload]) => [action, payload.pinToken]),
  ).toEqual([
    ["GET_REVIEW_QUEUE", "page-token"],
    ["GET_PARENT_REVIEW_DETAIL", "page-token"],
    ["FAMILY_REVIEW", "page-token"],
  ]);
});
