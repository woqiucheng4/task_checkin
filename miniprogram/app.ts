import { clearParentTabDataCache } from "./services/parent-tab-data-cache.js";
import "./services/compat.js";
import { cloudReady } from "./services/cloud-runtime.js";
import { clearParentPin } from "./services/parent-pin-session.js";

App({
  onHide() {
    clearParentPin();
    clearParentTabDataCache();
  },
  onPageNotFound(query) {
    if (/^\/?pages\/child\//.test(query.path)) {
      wx.reLaunch({ url: "/pages/parent/home/index?legacy=child" });
    }
  },
  onLaunch() {
    void cloudReady().catch((error) => {
      console.error("[CloudBase] 初始化失败", error);
      wx.showToast({ icon: "none", title: "云服务暂不可用，请稍后重试" });
    });
  },
});
