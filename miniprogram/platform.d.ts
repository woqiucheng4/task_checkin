declare const App: (options: {
  readonly onHide?: () => void;
  readonly onLaunch?: () => void;
  readonly onPageNotFound?: (query: { readonly path: string }) => void;
}) => void;
interface MiniPageInstance {
  readonly data: Readonly<Record<string, unknown>>;
  setData(data: object): void;
}

declare const Page: (
  options: ThisType<MiniPageInstance> & Readonly<Record<string, unknown>>,
) => void;
interface MiniComponentInstance {
  readonly data: Readonly<Record<string, unknown>>;
  readonly properties: Readonly<Record<string, unknown>>;
  triggerEvent(name: string, detail?: unknown): void;
  setData(data: object): void;
}

declare const Component: (options: {
  readonly data?: Readonly<Record<string, unknown>>;
  readonly lifetimes?: ThisType<MiniComponentInstance> & Readonly<Record<string, unknown>>;
  readonly properties?: Readonly<Record<string, unknown>>;
  readonly methods?: ThisType<MiniComponentInstance> & Readonly<Record<string, unknown>>;
}) => void;

interface MiniCloud {
  callFunction(input: {
    readonly data: Readonly<Record<string, unknown>>;
    readonly name: string;
  }): Promise<{ readonly result?: unknown }>;
  uploadFile(input: {
    readonly cloudPath: string;
    readonly filePath: string;
  }): Promise<{ readonly fileID: string }>;
  init(): Promise<void>;
}
declare const wx: {
  login(input: {
    readonly success: (result: { readonly code: string }) => void;
    readonly fail: () => void;
  }): void;

  getUserProfile(input: {
    readonly desc: string;
  }): Promise<{ readonly userInfo: { readonly avatarUrl?: string; readonly nickName?: string } }>;
  downloadFile(input: { readonly url: string }): Promise<{
    readonly statusCode: number;
    readonly tempFilePath: string;
  }>;
  getFileSystemManager(): { readFileSync(path: string, encoding: "base64"): string };
  getStorageSync(key: string): unknown;
  setStorageSync(key: string, value: unknown): void;
  getWindowInfo(): {
    statusBarHeight: number;
    safeArea?: { top: number; bottom: number };
    windowWidth: number;
  };
  getMenuButtonBoundingClientRect(): { bottom: number; top: number; height: number };
  readonly cloud: {
    Cloud: new (input: { resourceAppid: string; resourceEnv: string }) => MiniCloud;
    callFunction(input: {
      readonly data: Readonly<Record<string, unknown>>;
      readonly name: string;
    }): Promise<{ readonly result?: unknown }>;
    init(input: { readonly env: string; readonly traceUser: boolean }): void;
    uploadFile(input: {
      readonly cloudPath: string;
      readonly filePath: string;
    }): Promise<{ readonly fileID: string }>;
  };
  chooseMedia(input: {
    readonly count: number;
    readonly mediaType: readonly ("image" | "video")[];
    readonly sourceType: readonly ("album" | "camera")[];
    readonly sizeType?: readonly ("original" | "compressed")[];
  }): Promise<{ readonly tempFiles: readonly { readonly tempFilePath: string }[] }>;
  compressImage?(input: {
    readonly src: string;
    readonly quality?: number;
    readonly compressedWidth?: number;
  }): Promise<{ readonly tempFilePath: string }>;
  previewImage?(input: { readonly urls: readonly string[]; readonly current?: string }): void;
  requestSubscribeMessage?(input: {
    readonly tmplIds: readonly string[];
  }): Promise<Readonly<Record<string, string>>>;
  getRecorderManager?(): {
    start(options: {
      readonly duration: number;
      readonly sampleRate: number;
      readonly numberOfChannels: number;
      readonly encodeBitRate: number;
      readonly format: "mp3" | "aac";
    }): void;
    stop(): void;
    onStop(
      callback: (res: { readonly tempFilePath: string; readonly duration: number }) => void,
    ): void;
    onError(callback: (res: { readonly errMsg?: string }) => void): void;
  };
  createInnerAudioContext?(): {
    src: string;
    play(): void;
    stop(): void;
    destroy(): void;
    onEnded(callback: () => void): void;
    onError(callback: (err: unknown) => void): void;
  };
  navigateBack(input?: { readonly delta?: number; readonly fail?: () => void }): void;
  navigateTo(input: { readonly url: string }): void;
  redirectTo(input: { readonly url: string }): void;
  reLaunch(input: { readonly url: string }): void;
  showToast(input: { readonly icon?: "none" | "success"; readonly title: string }): void;
};
