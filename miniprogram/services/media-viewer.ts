export interface CachedMediaEntry {
  readonly url: string;
  readonly kind: "image" | "audio";
  readonly cachedAt: number;
}

export const MEDIA_URL_TTL_MS = 30 * 60 * 1000;

const mediaCache = new Map<string, CachedMediaEntry>();

export function clearMediaUrlCache(): void {
  mediaCache.clear();
}

export async function loadMediaUrls(
  assetIds: readonly string[],
  fetchAsset: (assetId: string) => Promise<{ downloadUrl?: string; mimeType?: string }>,
  nowMs = Date.now(),
): Promise<{
  readonly urls: readonly string[];
  readonly audioUrls: readonly string[];
  readonly expiredCount: number;
}> {
  const urls: string[] = [];
  const audioUrls: string[] = [];
  let expiredCount = 0;
  for (const assetId of assetIds) {
    const cached = mediaCache.get(assetId);
    if (cached && nowMs - cached.cachedAt < MEDIA_URL_TTL_MS) {
      if (cached.kind === "audio") audioUrls.push(cached.url);
      else urls.push(cached.url);
      continue;
    }
    try {
      const asset = await fetchAsset(assetId);
      if (asset.downloadUrl) {
        const kind: "image" | "audio" = asset.mimeType?.startsWith("audio/") ? "audio" : "image";
        mediaCache.set(assetId, { url: asset.downloadUrl, kind, cachedAt: nowMs });
        if (kind === "audio") audioUrls.push(asset.downloadUrl);
        else urls.push(asset.downloadUrl);
      } else {
        expiredCount += 1;
      }
    } catch {
      expiredCount += 1;
    }
  }
  return { urls, audioUrls, expiredCount };
}
