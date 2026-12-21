import type { CoreAction } from "../../src/application/core-api.js";
import type { CommandResult } from "../../src/shared/result.js";

export const DEFAULT_MEDIA_RETENTION_DAYS = 15;
export const MAX_IMAGES_PER_SUBMISSION = 3;
export const MAX_AUDIO_PER_SUBMISSION = 1;
export const MAX_AUDIO_SECONDS = 60;
const TARGET_COMPRESSED_BYTES = 350_000;

function base64ByteSize(base64: string): number {
  return (base64.length * 3) / 4 - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
}

export async function readCompressedBase64(filePath: string): Promise<string> {
  let currentPath = filePath;
  if (typeof wx !== "undefined" && typeof wx.compressImage === "function") {
    try {
      const first = await wx.compressImage({
        src: filePath,
        quality: 65,
        compressedWidth: 1280,
      });
      if (first?.tempFilePath) currentPath = first.tempFilePath;
    } catch {
      currentPath = filePath;
    }
  }
  let base64 = wx.getFileSystemManager().readFileSync(currentPath, "base64");
  if (
    base64ByteSize(base64) > TARGET_COMPRESSED_BYTES &&
    typeof wx !== "undefined" &&
    typeof wx.compressImage === "function"
  ) {
    try {
      const second = await wx.compressImage({
        src: currentPath,
        quality: 45,
        compressedWidth: 1024,
      });
      if (second?.tempFilePath) {
        base64 = wx.getFileSystemManager().readFileSync(second.tempFilePath, "base64");
      }
    } catch {
      // Keep the first compressed output when a second pass fails.
    }
  }
  return base64;
}

export function imageUploadMetadata(base64: string): {
  readonly mimeType: string;
  readonly byteSize: number;
} {
  const mimeType = base64.startsWith("/9j/")
    ? "image/jpeg"
    : base64.startsWith("iVBORw0KGgo")
      ? "image/png"
      : base64.startsWith("UklGR")
        ? "image/webp"
        : "";
  const byteSize = base64ByteSize(base64);
  if (!mimeType || byteSize > 1_000_000 || byteSize < 1)
    throw new Error("请选择小于 1 MB 的 JPG、PNG 或 WebP 图片");
  return { byteSize, mimeType };
}

export async function uploadEvidence(
  client: {
    execute(
      action: CoreAction,
      payload: Readonly<Record<string, unknown>>,
    ): Promise<CommandResult<unknown>>;
  },
  assignmentId: string,
  base64: string,
): Promise<string> {
  const { byteSize, mimeType } = imageUploadMetadata(base64);
  const intent = await client.execute("CREATE_UPLOAD_INTENT", {
    assignmentId,
    purpose: "SUBMISSION_EVIDENCE",
    mimeType,
    byteSize,
    retentionDays: DEFAULT_MEDIA_RETENTION_DAYS,
  });
  if (!intent.ok) throw new Error(intent.error.message);
  const { asset } = intent.data as { asset: { id: string } };
  const upload = await client.execute("UPLOAD_MEDIA_CONTENT", { assetId: asset.id, base64 });
  if (!upload.ok) throw new Error(upload.error.message);
  const saved = upload.data as { id: string; status: string };
  if (saved.id !== asset.id || saved.status !== "ACTIVE") throw new Error("图片未上传完成，请重试");
  return saved.id;
}

export async function uploadAudioEvidence(
  client: {
    execute(
      action: CoreAction,
      payload: Readonly<Record<string, unknown>>,
    ): Promise<CommandResult<unknown>>;
  },
  assignmentId: string,
  base64: string,
  format: "mp3" | "aac" = "mp3",
): Promise<string> {
  const mimeType = format === "aac" ? "audio/aac" : "audio/mpeg";
  const byteSize = base64ByteSize(base64);
  if (byteSize > 1_000_000 || byteSize < 1) {
    throw new Error("语音文件大小超过 1 MB，请缩短录音时长");
  }
  const intent = await client.execute("CREATE_UPLOAD_INTENT", {
    assignmentId,
    purpose: "SUBMISSION_EVIDENCE",
    mimeType,
    byteSize,
    retentionDays: DEFAULT_MEDIA_RETENTION_DAYS,
  });
  if (!intent.ok) throw new Error(intent.error.message);
  const { asset } = intent.data as { asset: { id: string } };
  const upload = await client.execute("UPLOAD_MEDIA_CONTENT", { assetId: asset.id, base64 });
  if (!upload.ok) throw new Error(upload.error.message);
  const saved = upload.data as { id: string; status: string };
  if (saved.id !== asset.id || saved.status !== "ACTIVE") throw new Error("语音未上传完成，请重试");
  return saved.id;
}
