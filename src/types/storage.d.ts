type CustomProfile = {
  id: string
  name: string
  createdAt: number
  updatedAt?: number
  config: LocalStorageConfig
}

/**
 * 核心脚本的通信标识，每次浏览器会话重新生成
 */
type StorageChannel = {
  id: string  // 核心脚本通知内容脚本所用的事件名
  secret: string  // 核心脚本之间派生通信标识、签名与页面种子的密钥
}

type LocalStorage = {
  version: string
  channel?: StorageChannel  // 通信标识
  config: LocalStorageConfig  // 配置
  policies: LocalStoragePolicies  // 策略
  profiles?: CustomProfile[]  // 用户自定义保存的指纹预设
}

type LogLevelString = "DEBUG" | "INFO" | "WARN" | "ERROR" | "NONE";

type LocalStorageConfig = {
  enable: boolean
  // 种子
  seed: {
    browser: number
    global: number
  }
  // 指纹
  fp: HookFingerprint
  // 操作
  action: {
    fastInject: boolean
    ipInfo: {
      enable: boolean
      intervalMin: number
      enableTimezone: boolean
      enableLanguages: boolean
    }
    fonts: {
      enable: boolean
      allowlist: string[]
      blocklist: string[]
    }
    cloudflare: {
      enable: boolean  // 在 Turnstile 组件（challenges.cloudflare.com）上跳过注入，避免误伤真人验证
      /**
       * 是否同时信任站点自身域名下的验证页信号（URL 路径、Server-Timing、页面 DOM、同源 /cdn-cgi/challenge-platform/ 脚本）
       * 这些信号均可由站点伪造，开启后站点能借此关闭防护，因此默认关闭
       */
      sitePages?: boolean
    }
  }
  // 输入
  input: {
    globalSeed: string
    ipInfo?: {
      ip: string
      countryCode: string
      timezone: string
      languages?: string[]
      createdAt: number
    }
  }
  // 订阅
  subscribe: {
    url: string
  }
  // 首选项
  prefs: {
    language: string
    theme: 'system' | 'light' | 'dark',
    logLevel: LogLevelString
  }
}

type LocalStoragePolicies = {
  whitelist: string[]
  blacklist: string[]
  isBlacklistMode: boolean  // 是否使用黑名单模式
}

type HookFingerprint = {
  navigator: {
    clientHints: DefaultHookMode | ValueHookMode<ClientHintsInfo>
    languages: DefaultHookMode | RandomHookMode | ValueHookMode<string[]>
    hardwareConcurrency: DefaultHookMode | RandomHookMode | ValueHookMode<number>
    deviceMemory: DefaultHookMode | RandomHookMode | ValueHookMode<number>
  }
  screen: {
    size: DefaultHookMode | RandomHookMode | ValueHookMode<ScreenSize>
    depth: DefaultHookMode | RandomHookMode | ValueHookMode<ScreenDepth>
  }
  normal: {
    gpuInfo: DefaultHookMode | ValueHookMode<GpuInfo>
  }
  other: {
    timezone: DefaultHookMode | ValueHookMode<TimeZoneInfo>
    canvas: DefaultHookMode | RandomHookMode
    canvasCjk: DefaultHookMode | EnableHookMode  // 阻止通过 Canvas 探测中文环境
    audio: DefaultHookMode | RandomHookMode
    webgl: DefaultHookMode | RandomHookMode
    webrtc: DefaultHookMode | EnableHookMode | DisableHookMode
    dnsPrefetch: DefaultHookMode | DisableHookMode  // disabled: 关闭浏览器网络预测，不受黑白名单影响
    font: DefaultHookMode | RandomHookMode
    webgpu: DefaultHookMode | RandomHookMode
    domRect: DefaultHookMode | RandomHookMode
    emoji: DefaultHookMode | RandomHookMode
    serviceWorker: DefaultHookMode | DisableHookMode
    speech: DefaultHookMode | EnableHookMode | DisableHookMode  // enabled: 隐藏中文本地语音, disabled: 空列表
    battery: DefaultHookMode | EnableHookMode | DisableHookMode  // enabled: 伪装为接通电源, disabled: 拒绝访问
  }
}

type HookFingerprintKey = keyof HookFingerprint['navigator'] | keyof HookFingerprint['screen'] | keyof HookFingerprint['other'] | keyof HookFingerprint['normal']

type WindowStorage = {
  host: string
  loadId?: string  // 页面标识，可公开；页面种子由通信密钥与它派生
  seed: number
  hooked: boolean
  browser?: BrowserType
  workerBlob?: 'allow' | 'deny'  // 页面 CSP 是否允许把 URL Worker 换成 blob Worker，未知时不替换
  myProxy?: WeakSet<object>  // 同源框架共享的代理注册表
  symbol?: {
    raw: symbol
    winKey?: symbol
  }
}
