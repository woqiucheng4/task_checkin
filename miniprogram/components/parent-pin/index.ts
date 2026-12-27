import { command } from "../../services/session-runtime.js";
import { clearParentPin, pinGeneration, saveParentPin } from "../../services/parent-pin-session.js";
import { requireCurrentChild } from "../../pages/parent/child-context.js";

type Grant = { token: string; expiresAt: string; recoveryCode?: string };
function loginCode(): Promise<string> {
  return new Promise((resolve, reject) =>
    wx.login({
      success: ({ code }) => (code ? resolve(code) : reject(new Error("未取得微信确认，请重试"))),
      fail: () => reject(new Error("微信确认失败，请重试")),
    }),
  );
}
async function load(component: MiniComponentInstance) {
  component.setData({ loading: true, error: "" });
  try {
    const childId = String(component.properties.childId || "");
    await requireCurrentChild(childId);
    const result = await command<{ configured: boolean }>("GET_PARENT_PIN_STATUS", { childId });
    component.setData({
      mode: result.configured ? (component.properties.settings ? "CHANGE" : "VERIFY") : "SET",
    });
  } catch (error) {
    component.setData({ error: error instanceof Error ? error.message : "加载失败" });
  } finally {
    component.setData({ loading: false });
  }
}
Component({
  properties: { childId: { type: String, value: "" }, settings: { type: Boolean, value: false } },
  data: {
    loading: true,
    working: false,
    mode: "",
    pin: "",
    confirmPin: "",
    oldPin: "",
    recoveryInput: "",
    recoveryCode: "",
    error: "",
  },
  lifetimes: {
    attached() {
      void load(this);
    },
    detached() {
      this.setData({ pin: "", confirmPin: "", oldPin: "", recoveryInput: "", recoveryCode: "" });
    },
  },
  methods: {
    retry() {
      void load(this);
    },
    edit(event: { currentTarget: { dataset: { field: string } }; detail: { value: string } }) {
      const field = event.currentTarget.dataset.field;
      if (["pin", "confirmPin", "oldPin", "recoveryInput"].includes(field))
        this.setData({ [field]: event.detail.value });
    },
    changeMode(event: { currentTarget: { dataset: { mode: string } } }) {
      if (this.data.working) return;
      const mode = event.currentTarget.dataset.mode;
      if (mode !== "RESET" && mode !== "CHANGE" && mode !== "VERIFY") return;
      this.setData({ mode, error: "", pin: "", confirmPin: "", oldPin: "", recoveryInput: "" });
    },
    async submit() {
      if (this.data.working || this.data.loading || !this.data.mode) return;
      const mode = String(this.data.mode);
      const pin = String(this.data.pin);
      if (!/^[0-9]{6}$/.test(pin)) return this.setData({ error: "请输入 6 位数字 PIN" });
      if (mode !== "VERIFY" && pin !== this.data.confirmPin)
        return this.setData({ error: "两次输入的 PIN 不一致" });
      const childId = String(this.properties.childId || "");
      clearParentPin();
      const started = pinGeneration();
      this.setData({ working: true, error: "" });
      try {
        await requireCurrentChild(childId);
        const proof = mode === "CHANGE" || mode === "RESET" ? await loginCode() : undefined;
        if (pinGeneration() !== started) return;
        const grant = await command<Grant>(
          mode === "SET"
            ? "SET_PARENT_PIN"
            : mode === "VERIFY"
              ? "VERIFY_PARENT_PIN"
              : mode === "CHANGE"
                ? "CHANGE_PARENT_PIN"
                : "RESET_PARENT_PIN",
          {
            childId,
            pin,
            ...(proof ? { loginCode: proof } : {}),
            ...(mode === "CHANGE" ? { oldPin: this.data.oldPin } : {}),
            ...(mode === "RESET" ? { recoveryCode: this.data.recoveryInput } : {}),
          },
        );
        await requireCurrentChild(childId);
        if (!saveParentPin(childId, grant, started)) return;
        this.setData({ pin: "", confirmPin: "", oldPin: "", recoveryInput: "" });
        if (grant.recoveryCode) this.setData({ recoveryCode: grant.recoveryCode });
        else this.triggerEvent("unlocked");
      } catch (error) {
        if (pinGeneration() !== started) return;
        this.setData({
          error: error instanceof Error ? error.message : "验证失败，请重试",
          pin: "",
          confirmPin: "",
          oldPin: "",
          recoveryInput: "",
        });
        // A setup response may have been lost. Reload status to switch to verify;
        // old-PIN + WeChat confirmation can create a new recovery code in settings.
        if (mode === "SET") {
          const message = this.data.error;
          await load(this);
          this.setData({ error: message });
        }
      } finally {
        this.setData({ working: false });
      }
    },
    savedRecovery() {
      this.setData({ recoveryCode: "" });
      this.triggerEvent("unlocked");
    },
  },
});
