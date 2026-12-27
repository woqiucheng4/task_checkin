import { it, expect, vi, afterEach } from "vitest";
import { CoreApiClient } from "../../miniprogram/services/core-api.js";
import {
  loadParentTabData,
  clearParentTabDataCache,
} from "../../miniprogram/services/parent-tab-data-cache.js";
afterEach(() => {
  clearParentTabDataCache();
  vi.useRealTimers();
});
it("deduplicates tab preload per child and expires on a Shanghai date change or after 30 seconds", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-23T15:59:55Z"));
  const read = vi.fn(async () => 1);
  const load = (id = "a") => loadParentTabData(id, "tasks", read);
  await Promise.all([load(), load()]);
  expect(read).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(6000);
  await load();
  await load("b");
  await load("b");
  expect(read).toHaveBeenCalledTimes(3);
  vi.advanceTimersByTime(30001);
  await load("b");
  expect(read).toHaveBeenCalledTimes(4);
});
it.each([
  "PUBLISH_FAMILY_TASK",
  "PUBLISH_TASK_DRAFT",
  "FAMILY_REVIEW",
  "SUBMIT_TASK",
  "UPDATE_CHILD",
  "HARVEST_TREE",
] as const)("invalidates even unfinished preloads on %s", async (action) => {
  const client = new CoreApiClient(
    { callFunction: async () => ({ result: { ok: true, data: {} } }) },
    () => "test-request",
  );
  let resolveOld: (value: number) => void = () => {};
  const old = loadParentTabData(
    "a",
    "tasks",
    () =>
      new Promise<number>((resolve) => {
        resolveOld = resolve;
      }),
  );
  await client.execute(action, {});
  expect(await loadParentTabData("a", "tasks", async () => 2)).toBe(2);
  resolveOld(1);
  await old;
  expect(await loadParentTabData("a", "tasks", async () => 3)).toBe(2);
});
it("does not retain failed preloads", async () => {
  await expect(
    loadParentTabData("a", "orchard", async () => {
      throw new Error("offline");
    }),
  ).rejects.toThrow("offline");
  expect(await loadParentTabData("a", "orchard", async () => 2)).toBe(2);
});
