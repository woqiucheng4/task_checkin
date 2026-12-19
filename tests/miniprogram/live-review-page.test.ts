import { afterEach, expect, it, vi } from "vitest";
import { clearMediaUrlCache } from "../../miniprogram/services/media-viewer.js";

const session = vi.hoisted(() => ({
  command: vi.fn(),
  showError: vi.fn(),
  taskDetail: vi
    .fn()
    .mockResolvedValue({ title: "草稿标题", taskState: "PENDING", source: "FAMILY" }),
}));
vi.mock("../../miniprogram/services/session-runtime.js", () => session);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  clearMediaUrlCache();
});
it.each(["parent", "teacher"])(
  "loads authorized child identity without preloading media, then fetches on tap in %s review",
  async (role) => {
    type Definition = {
      data: Record<string, unknown>;
      onLoad(this: MiniPageInstance, query: { id: string }): Promise<void>;
      viewPhotos(this: MiniPageInstance): Promise<void>;
    };
    let definition: Definition | undefined;
    vi.stubGlobal("Page", (value: Definition) => {
      definition = value;
    });
    const previewImage = vi.fn();
    vi.stubGlobal("wx", { previewImage, showToast: vi.fn() });
    session.command.mockImplementation(async (action: string) =>
      action === "GET_ASSIGNMENT_DETAIL"
        ? {
            title: "已提交任务",
            childLabel: "审核对象小新",
            source: role === "parent" ? "FAMILY" : "SCHOOL",
            taskState: "SUBMITTED",
            academicState: role === "parent" ? "NOT_REQUIRED" : "PENDING",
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
      canReview: true,
    });
    expect(session.command).not.toHaveBeenCalledWith("READ_MEDIA_ASSET", expect.anything());

    await page.viewPhotos();
    expect(session.command).toHaveBeenCalledWith("READ_MEDIA_ASSET", { assetId: "media-own" });
    expect(page.data).toMatchObject({
      mediaLoaded: true,
      expiredCount: 0,
      images: ["https://storage.example/signed-photo"],
    });
    expect(previewImage).toHaveBeenCalledWith({
      urls: ["https://storage.example/signed-photo"],
      current: "https://storage.example/signed-photo",
    });

    // Second view hits memory cache without another READ_MEDIA_ASSET call.
    const callCountAfterFirstView = session.command.mock.calls.length;
    await page.viewPhotos();
    expect(session.command.mock.calls.length).toBe(callCountAfterFirstView);
  },
);
