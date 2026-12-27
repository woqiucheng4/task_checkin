// Only root-tab read models live here. Never cache review details, PIN grants or media URLs.
type Tab = "dashboard" | "tasks" | "orchard";
const entries = new Map<Tab, { scope: string; expires: number; result: Promise<unknown> }>();

export function loadParentTabData<T>(
  childId: string,
  tab: Tab,
  loader: () => Promise<T>,
): Promise<T> {
  if (!childId) return loader();
  const now = Date.now();
  const scope = JSON.stringify([childId, Math.floor((now + 8 * 3600000) / 86400000)]);
  const entry = entries.get(tab);
  if (entry?.scope === scope && entry.expires > now) return entry.result as Promise<T>;
  // Install the promise only once. Late completion after invalidation never repopulates the cache.
  const result = loader().catch((error) => {
    if (entries.get(tab)?.result === result) entries.delete(tab);
    throw error;
  });
  entries.set(tab, { scope, expires: now + 30000, result });
  return result;
}

export function clearParentTabDataCache() {
  entries.clear();
}
