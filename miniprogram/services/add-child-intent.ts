const PENDING_ADD_CHILD_KEY = "task_checkin_pending_add_child_v1";

type PendingAddChild = {
  readonly familyId: string;
  readonly nickname: string;
  readonly requestId: string;
};

function readPendingAddChild(): PendingAddChild | undefined {
  const value = wx.getStorageSync(PENDING_ADD_CHILD_KEY) as Partial<PendingAddChild> | undefined;
  if (
    typeof value?.familyId !== "string" ||
    typeof value.nickname !== "string" ||
    typeof value.requestId !== "string" ||
    !value.familyId ||
    !value.nickname ||
    !value.requestId
  ) {
    return undefined;
  }
  return value as PendingAddChild;
}

function createRequestId(): string {
  return globalThis.crypto?.randomUUID?.() || `add-child-${Date.now()}-${Math.random()}`;
}

export function pendingChildRequest(familyId: string, nickname: string) {
  const pending = readPendingAddChild();
  if (pending) {
    if (pending.familyId !== familyId || pending.nickname !== nickname)
      throw new Error("上次添加孩子请求尚未确认，请使用原昵称重试");
    return pending.requestId;
  }
  const requestId = createRequestId();
  wx.setStorageSync(PENDING_ADD_CHILD_KEY, {
    familyId,
    nickname,
    requestId,
  } satisfies PendingAddChild);
  return requestId;
}
export function finishChildRequest() {
  wx.setStorageSync(PENDING_ADD_CHILD_KEY, {});
}
