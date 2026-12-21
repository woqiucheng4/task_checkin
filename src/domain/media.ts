import type { MediaAsset } from "./model.js";
import { DomainError } from "../shared/errors.js";

export const ALLOWED_IMAGE_MIME_TYPES: readonly MediaAsset["mimeType"][] = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

export const ALLOWED_AUDIO_MIME_TYPES: readonly MediaAsset["mimeType"][] = [
  "audio/mpeg",
  "audio/aac",
];

export const ALLOWED_MEDIA_MIME_TYPES: readonly MediaAsset["mimeType"][] = [
  ...ALLOWED_IMAGE_MIME_TYPES,
  ...ALLOWED_AUDIO_MIME_TYPES,
];

export const FREE_TIER_MEDIA_LIMITS = {
  maxImagesPerSubmission: 3,
  maxAudioPerSubmission: 1,
  maxAudioSeconds: 60,
  retentionDays: 15,
} as const;

export function assertValidMediaInput(input: {
  readonly mimeType: string;
  readonly byteSize: number;
  readonly retentionDays: number;
  readonly purpose?: MediaAsset["purpose"];
}): asserts input is {
  readonly mimeType: MediaAsset["mimeType"];
  readonly byteSize: number;
  readonly retentionDays: number;
  readonly purpose?: MediaAsset["purpose"];
} {
  const allowed =
    input.purpose === undefined || input.purpose === "SUBMISSION_EVIDENCE"
      ? ALLOWED_MEDIA_MIME_TYPES
      : ALLOWED_IMAGE_MIME_TYPES;
  if (!allowed.includes(input.mimeType as MediaAsset["mimeType"])) {
    throw new DomainError(
      "INVALID_INPUT",
      allowed === ALLOWED_MEDIA_MIME_TYPES
        ? "只支持 JPEG、PNG、WebP 图片或 MP3、AAC 语音"
        : "只支持 JPEG、PNG 或 WebP 图片",
    );
  }
  if (!Number.isInteger(input.byteSize) || input.byteSize < 1 || input.byteSize > 10_000_000) {
    throw new DomainError("INVALID_INPUT", "图片大小必须在 1 字节至 10 MB 之间");
  }
  if (
    !Number.isInteger(input.retentionDays) ||
    input.retentionDays < 1 ||
    input.retentionDays > 365
  ) {
    throw new DomainError("INVALID_INPUT", "图片保存期限必须是 1 至 365 天");
  }
}

export function addDays(instant: string, days: number): string {
  const date = new Date(instant);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
}
