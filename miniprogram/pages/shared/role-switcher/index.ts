import { accountShell, showError } from "../../../services/session-runtime.js";

function createGateChallenge(): { question: string; expected: number } {
  const left = 6 + Math.floor(Math.random() * 4);
  const right = 6 + Math.floor(Math.random() * 4);
  return { question: `${left} × ${right} = ?`, expected: left * right };
}

Page({
  data: {
    roles: [],
    fromChild: false,
    gateOpen: false,
    gateQuestion: "",
    gateExpected: 0,
    gateAnswer: "",
    gateError: "",
    pendingPath: "",
    pendingLabel: "",
  },
  onLoad(query?: { from?: string }) {
    this.setData({ fromChild: query?.from === "child" });
  },
  async onShow() {
    try {
      const shell = await accountShell(true);
      this.setData({
        roles: [
          ...(shell.families.some((f) => f.children.length)
            ? [
                { label: "孩子", path: "/pages/child/today/index", adult: false },
                { label: "家长", path: "/pages/parent/home/index", adult: true },
              ]
            : [{ label: "创建我的家庭", path: "/pages/bootstrap/index", adult: false }]),
          { label: "教师／助教", path: "/pages/teacher/home/index", adult: true },
        ],
      });
    } catch (error) {
      showError(error);
    }
  },
  choose(event: {
    currentTarget: { dataset: { path?: string; adult?: boolean; label?: string } };
  }) {
    const { path, adult, label } = event.currentTarget.dataset;
    if (!path) return;
    if (this.data.fromChild && adult) {
      const challenge = createGateChallenge();
      this.setData({
        gateOpen: true,
        gateQuestion: challenge.question,
        gateExpected: challenge.expected,
        gateAnswer: "",
        gateError: "",
        pendingPath: path,
        pendingLabel: label || "成人身份",
      });
      return;
    }
    wx.redirectTo({ url: path });
  },
  editGateAnswer(event: { detail: { value?: string } }) {
    this.setData({ gateAnswer: event.detail.value || "", gateError: "" });
  },
  cancelGate() {
    this.setData({ gateOpen: false, gateAnswer: "", gateError: "", pendingPath: "" });
  },
  confirmGate() {
    const answer = Number(String(this.data.gateAnswer || "").trim());
    if (!Number.isFinite(answer) || answer !== Number(this.data.gateExpected)) {
      const next = createGateChallenge();
      this.setData({
        gateError: "答案不正确，请由家长协助切换",
        gateAnswer: "",
        gateQuestion: next.question,
        gateExpected: next.expected,
      });
      return;
    }
    const target = String(this.data.pendingPath || "");
    this.setData({ gateOpen: false, gateAnswer: "", gateError: "", pendingPath: "" });
    if (target) wx.redirectTo({ url: target });
  },
});
