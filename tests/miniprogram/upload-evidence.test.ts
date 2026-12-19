import { afterEach, expect, it, vi } from "vitest";
import {
  DEFAULT_MEDIA_RETENTION_DAYS,
  readCompressedBase64,
  uploadEvidence,
} from "../../miniprogram/services/upload-evidence.js";

afterEach(() => vi.unstubAllGlobals());

it("submits a server-owned media id with 15-day retention rather than the underlying cloud file id", async () => {
  const calls: unknown[] = [];
  const assetId = await uploadEvidence(
    {
      async execute(action, payload) {
        calls.push({ action, payload });
        return {
          ok: true,
          data:
            action === "CREATE_UPLOAD_INTENT"
              ? { asset: { id: "media-new" } }
              : {
                  id: "media-new",
                  fileId: "cloud://env/task-checkin/family/file",
                  status: "ACTIVE",
                },
        };
      },
    },
    "assignment-own",
    "/9j/4AAB/9k=",
  );
  expect(assetId).toBe("media-new");
  expect(DEFAULT_MEDIA_RETENTION_DAYS).toBe(15);
  expect(calls).toEqual([
    {
      action: "CREATE_UPLOAD_INTENT",
      payload: {
        assignmentId: "assignment-own",
        purpose: "SUBMISSION_EVIDENCE",
        mimeType: "image/jpeg",
        byteSize: 8,
        retentionDays: 15,
      },
    },
    { action: "UPLOAD_MEDIA_CONTENT", payload: { assetId: "media-new", base64: "/9j/4AAB/9k=" } },
  ]);
});

it("compresses selected images before reading base64 for upload", async () => {
  const compressImage = vi.fn().mockResolvedValue({ tempFilePath: "/tmp/compressed.jpg" });
  const readFileSync = vi.fn().mockReturnValue("/9j/4AAB/9k=");
  vi.stubGlobal("wx", {
    compressImage,
    getFileSystemManager: () => ({ readFileSync }),
  });

  const base64 = await readCompressedBase64("/tmp/original.jpg");
  expect(compressImage).toHaveBeenCalledWith({
    src: "/tmp/original.jpg",
    quality: 65,
    compressedWidth: 1280,
  });
  expect(readFileSync).toHaveBeenCalledWith("/tmp/compressed.jpg", "base64");
  expect(base64).toBe("/9j/4AAB/9k=");
});
