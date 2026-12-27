import type { CoreApi } from "../../src/application/core-api.js";
export async function authorizeParentPin(
  api: CoreApi,
  childId: string,
  openId = "wx-scenario-guardian",
) {
  const status = await api.handle(
    { action: "GET_PARENT_PIN_STATUS", payload: { childId } },
    { openId },
  );
  if (!status.ok) throw new Error(status.error.message);
  const configured = (status.data as { configured: boolean }).configured;
  const result = await api.handle(
    {
      action: configured ? "VERIFY_PARENT_PIN" : "SET_PARENT_PIN",
      payload: { childId, pin: "123456" },
      requestId: `test-pin-${crypto.randomUUID()}`,
    },
    { openId },
  );
  if (!result.ok) throw new Error(result.error.message);
  return (result.data as { token: string }).token;
}
