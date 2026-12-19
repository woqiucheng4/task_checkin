import { FREE_TIER_MEDIA_LIMITS } from "./media.js";
import type { Plan, TenantScope } from "./model.js";

export interface MediaQuotaPolicy {
  readonly retentionDays: number;
  readonly maxImagesPerSubmission: number;
  readonly maxAudioPerSubmission: number;
  readonly maxAudioSeconds: number;
}

export function resolveMediaQuotaPolicy(plan?: Pick<Plan, "quotas">): MediaQuotaPolicy {
  if (!plan) return { ...FREE_TIER_MEDIA_LIMITS };
  const retentionDays = Math.min(
    365,
    Math.max(1, Math.trunc(plan.quotas.mediaRetentionDays ?? FREE_TIER_MEDIA_LIMITS.retentionDays)),
  );
  const maxImagesPerSubmission = Math.min(
    9,
    Math.max(
      1,
      Math.trunc(
        plan.quotas.maxImagesPerSubmission ?? FREE_TIER_MEDIA_LIMITS.maxImagesPerSubmission,
      ),
    ),
  );
  const maxAudioPerSubmission = Math.min(
    3,
    Math.max(
      0,
      Math.trunc(plan.quotas.maxAudioPerSubmission ?? FREE_TIER_MEDIA_LIMITS.maxAudioPerSubmission),
    ),
  );
  return {
    retentionDays,
    maxImagesPerSubmission,
    maxAudioPerSubmission,
    maxAudioSeconds: FREE_TIER_MEDIA_LIMITS.maxAudioSeconds,
  };
}

export function sameTenantScope(left: TenantScope, right: TenantScope): boolean {
  if (left.kind !== right.kind) {
    return false;
  }
  if (left.kind === "FAMILY" && right.kind === "FAMILY") {
    return left.familyId === right.familyId;
  }
  if (left.kind === "ORGANIZATION" && right.kind === "ORGANIZATION") {
    return left.organizationId === right.organizationId;
  }
  if (left.kind === "CONTENT_PROVIDER" && right.kind === "CONTENT_PROVIDER") {
    return left.contentProviderId === right.contentProviderId;
  }
  return left.kind === "PLATFORM" && right.kind === "PLATFORM";
}
