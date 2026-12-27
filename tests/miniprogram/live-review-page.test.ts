import { afterEach, expect, it, vi } from "vitest";
import { clearMediaUrlCache } from "../../miniprogram/services/media-viewer.js";

const session = vi.hoisted(() => ({
  command: vi.fn(),
  selectedChild: async () => "child-real",
  dashboard: async () => ({
    children: [{ id: "child-real", nickname: "小新" }],
    selectedChild: { id: "child-real", nickname: "小新" },
    selectionRequired: false,
  }),
  showError: vi.fn(),
  taskDetail: vi
    .fn()
    .mockResolvedValue({ title: "草稿标题", taskState: "PENDING", source: "FAMILY" }),
}));
vi.mock("../../miniprogram/services/session-runtime.js", () => session);
vi.mock("../../miniprogram/services/page-runtime.js", () => ({
  navigate: vi.fn(),
  replace: vi.fn(),
  coreApiClient: {
    execute: async (action: string, payload: object) => ({
      ok: true,
      data: await session.command(action, payload),
    }),
  },
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  clearMediaUrlCache();
});
it.each([
  ["parent", "FAMILY", true],
  ["parent", "LEARNING_GROUP", false],
  ["teacher", "LEARNING_GROUP", true],
] as const)(
  "shows the server-authorized child identity in the %s review for %s tasks",
  async (role, source, canReview) => {
    type Definition = {
      data: Record<string, unknown>;
      onLoad(this: MiniPageInstance, query: { id: string }): Promise<void>;
      viewPhotos(this: MiniPageInstance): Promise<void>;
    };
    let definition: Definition | undefined;
    vi.stubGlobal("Page", (value: Definition) => {
      definition = value;
    });
    vi.stubGlobal("wx", { previewImage: vi.fn(), showToast: vi.fn() });
    session.command.mockImplementation(async (action: string) =>
      action === (role === "parent" ? "GET_PARENT_REVIEW_DETAIL" : "GET_ASSIGNMENT_DETAIL")
        ? {
            title: "已提交任务",
            childLabel: "审核对象小新",
            source,
            taskState: "SUBMITTED",
            academicState: source === "FAMILY" ? "NOT_REQUIRED" : "PENDING",
            rewardState: "PROTECTED",
            submission: { text: "真实完成说明", mediaAssetIds: ["media-own"] },
          }
        : { downloadUrl: "https://storage.example/signed-photo" },
    );
    if (role === "parent") await import("../../miniprogram/pages/parent/review-detail/index.js");
    else await import("../../miniprogram/pages/teacher/review-detail/index.js");
    if (!definition) throw new Error("Page not registered");
    const page = {
      ...definition,
      data: { ...definition.data },
      setData(value: object) {
        Object.assign(this.data, value);
      },
    };
    await page.onLoad({ id: "assignment-own" });
    expect(page.data).toMatchObject({
      title: "已提交任务",
      childLabel: "审核对象小新",
      submissionText: "真实完成说明",
      mediaCount: 1,
      mediaLoaded: false,
      images: [],
      canReview,
    });
    await page.viewPhotos();
    expect(page.data).toMatchObject({
      mediaLoaded: true,
      images: ["https://storage.example/signed-photo"],
    });
  },
);
