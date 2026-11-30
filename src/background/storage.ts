import { genRandomSeed } from "@/utils/base";
import { sharedAsync } from "@/utils/timer";
import { reRequestHeader } from "./request";
import { HookType } from '@/types/enum'
import { hasUserScripts, reRegisterScript } from "./script";
import { logManager } from "@/utils/log";
import { setDnsPrefetchPolicy, setWebRTCPolicy } from "./privacy";
import { domainDedup, domainMergeDedup } from "@/utils/url";
import { reIpInfoAlarm } from "./ip-info";
import { reActionIcon } from "./icon";

let mContent: LocalStorageContext | undefined

type LocalStorageContext = {
  storage: LocalStorage
  nonce: number
}

const randNonce = () => Math.floor(Math.random() * 1e9);

const SESSION_INITED_KEY = 'inited'

/**
 * 标记当前浏览器会话已初始化，返回是否为会话内首次初始化
 * storage.session 在浏览器重启、扩展重载或更新时清空，Service Worker 被回收后重启时保留
 */
const markSessionInited = async (): Promise<boolean> => {
  try {
    const data = await chrome.storage.session.get(SESSION_INITED_KEY)
    if (data[SESSION_INITED_KEY]) return false
    await chrome.storage.session.set({ [SESSION_INITED_KEY]: true })
  } catch (_) { }
  return true
}

const randomHex = (bytes: number) => {
  const arr = crypto.getRandomValues(new Uint8Array(bytes))
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * 生成核心脚本的通信标识
 */
const genChannel = (): StorageChannel => ({
  id: 'e' + randomHex(12),
  secret: randomHex(16),
})

/**
 * 生成默认配置
 */
export const genDefaultLocalStorage = (): LocalStorage => {
  const manifest = chrome.runtime.getManifest()
  const sGlobal = genRandomSeed();
  return {
    version: manifest.version,
    channel: genChannel(),
    profiles: [],
    config: {
      enable: true,
      seed: {
        browser: genRandomSeed(),
        global: sGlobal,
      },
      fp: {
        navigator: {
          clientHints: { type: HookType.default },
          languages: { type: HookType.default },
          hardwareConcurrency: { type: HookType.default },
          deviceMemory: { type: HookType.default },
        },
        screen: {
          size: { type: HookType.default },
          depth: { type: HookType.default },
        },
        normal: {
          gpuInfo: { type: HookType.default },
        },
        other: {
          timezone: { type: HookType.default },
          canvas: { type: HookType.page },
          canvasCjk: { type: HookType.default },
          audio: { type: HookType.default },
          webgl: { type: HookType.page },
          webrtc: { type: HookType.default },
          dnsPrefetch: { type: HookType.default },
          font: { type: HookType.default },
          webgpu: { type: HookType.default },
          domRect: { type: HookType.default },
          emoji: { type: HookType.default },
          serviceWorker: { type: HookType.default },
          speech: { type: HookType.default },
          battery: { type: HookType.default },
        },
      },
      action: {
        fastInject: hasUserScripts() ? true : false,
        ipInfo: {
          enable: false,
          intervalMin: 5,
          enableTimezone: true,
          enableLanguages: true,
        },
        fonts: {
          enable: false,
          allowlist: [],
          blocklist: [],
        },
        cloudflare: {
          enable: true,
        },
      },
      input: {
        globalSeed: String(sGlobal),
      },
      subscribe: {
        url: 'config.json'
      },
      prefs: {
        language: navigator.language,
        theme: 'system',
        logLevel: 'NONE',
      },
    },
    policies: {
      whitelist: [],
      blacklist: [],
      isBlacklistMode: false,
    },
  }
}

/**
 * 合并存储, source 合并到 target
 * 会修改dst
 */
function deepMerge<T>(target: T, source: DeepPartial<T>): T {
  if (typeof target !== "object" || target === null) return source as T;
  if (typeof source !== "object" || source === null) return target;

  // 如果 source 是对象且包含 type 字段，则直接替换
  if ("type" in (source as any)) {
    return source as T;
  }

  const result: any = Array.isArray(target) ? [...target] : { ...target };

  for (const key of Object.keys(source)) {
    const srcVal = (source as any)[key];
    const tgtVal = (target as any)[key];

    if (
      typeof srcVal === "object" &&
      srcVal !== null &&
      !Array.isArray(srcVal)
    ) {
      // 如果子对象有 type 字段，直接替换
      if ("type" in srcVal) {
        result[key] = srcVal;
      } else {
        result[key] = deepMerge(tgtVal, srcVal);
      }
    } else {
      result[key] = srcVal;
    }
  }

  return result;
}


/**
 * 初始化默认配置
 */
export const initLocalStorage = sharedAsync(async () => {
  /* init config */
  const _curr = await chrome.storage.local.get() as LocalStorage
  let _default = genDefaultLocalStorage()

  /* clear */
  const rem = Object.keys(_curr).filter((key) => !(key in _default))
  if (rem.length) {
    chrome.storage.local.remove(rem)
  }

  /* set */
  const _storage: LocalStorage = {
    version: _default.version,
    profiles: Array.isArray(_curr.profiles) ? _curr.profiles : [],
    config: deepMerge(_default.config, _curr.config),
    policies: {
      whitelist: domainMergeDedup(
        _curr.policies?.whitelist,
        (_curr as any).whitelist,
        _default.policies.whitelist,
      ),
      blacklist: domainMergeDedup(
        _curr.policies?.blacklist,
        (_curr as any).blacklist,
        _default.policies.blacklist,
      ),
      isBlacklistMode: _curr.policies?.isBlacklistMode ?? _default.policies.isBlacklistMode,
    },
  }

  /**
   * 刷新浏览器种子与通信标识：仅在浏览器会话内首次初始化时刷新，Service Worker 被回收后重启沿用原值
   */
  const isSessionStart = await markSessionInited()
  if (isSessionStart) {
    _storage.config.seed.browser = genRandomSeed()
  }
  _storage.channel = (!isSessionStart && _curr.channel?.id && _curr.channel?.secret) ? _curr.channel : _default.channel

  /** 更新日志等级 */
  logManager.setLevel(_storage.config.prefs.logLevel)

  /** 其他 */
  mContent = {
    storage: _storage,
    nonce: randNonce(),
  }

  /* Service Worker 从空闲回收中唤醒且版本未变时，仅恢复内存上下文，避免每次唤醒重复写盘、重注册脚本或冲掉会话规则 */
  if (!isSessionStart && _curr.version === _default.version && _curr.channel?.id && _curr.channel?.secret && rem.length === 0) {
    reActionIcon(_storage.config.enable)
    return mContent;
  }

  await chrome.storage.local.set(_storage)
  reRegisterScript()
  reRequestHeader()
  /* 订阅同样只在会话开始时拉取，避免每次唤醒都覆盖用户的修改 */
  if (isSessionStart) applySubscribeStorage()

  reActionIcon(_storage.config.enable)

  onAfterInit(mContent)

  return mContent;
})

/**
 * 从url中拉取配置
 */
export const applySubscribeStorage = async () => {
  const { storage } = await getLocalStorage();

  let url = storage.config.subscribe.url.trim()
  if (url === '') return true;
  if (!url.includes("://")) url = chrome.runtime.getURL(url);

  /* 拉取内容 */
  const data = await fetch(url)
    .then(res => {
      if (!res.ok) throw new Error(res.statusText || `HTTP ${res.status}`)
      return res.json() as Promise<DeepPartial<LocalStorage>>
    })
    .catch(e => console.warn('Pull config failed: ' + e))

  if (!data || typeof data !== 'object') return false;

  /* 订阅拉取时不让远端模板覆盖用户当前填写的订阅地址 */
  if (data.config && typeof data.config === 'object') {
    delete data.config.subscribe
  }

  /* 加载配置 */
  await importContext(data)
  return true;
}

/**
 * 获取配置
 */
export const getLocalStorage = async () => {
  if (mContent !== undefined) {
    return mContent
  } else {
    return await initLocalStorage()
  }
}

let saveQueue: Promise<void> = Promise.resolve()

/**
 * 串行立即落盘存储配置，避免 MV3 Service Worker 休眠或快速重开弹窗时丢失 500ms 防抖内的修改
 */
export const saveContextToLocalStorage = () => {
  const task = saveQueue.then(async () => {
    if (!mContent) return;
    await chrome.storage.local.set(mContent.storage)
  })
  saveQueue = task.catch(() => { })
  return task
}

/**
 * 修改配置
 */
export const updateContext = async (v: DeepPartial<LocalStorage>) => {
  const ctx = await getLocalStorage()
  const storage = ctx.storage

  const prev: LocalStorage = JSON.parse(JSON.stringify(storage))

  await onBeforeUpdateContext(ctx, v);

  if (v.config) {
    storage.config = deepMerge(storage.config, v.config)
  }

  if (v.policies) {
    const nextWhitelist = v.policies.whitelist != null
      ? domainDedup(v.policies.whitelist as string[])
      : storage.policies.whitelist
    const nextBlacklist = v.policies.blacklist != null
      ? domainDedup(v.policies.blacklist as string[])
      : storage.policies.blacklist
    storage.policies = {
      ...storage.policies,
      ...v.policies,
      whitelist: nextWhitelist,
      blacklist: nextBlacklist,
    }
  }

  if (v.profiles) {
    storage.profiles = v.profiles as any
  }

  await onUpdateContext(ctx, prev, storage)

  return {
    prev, next: storage,
  }
}

/**
 * 导入配置
 */
export const importContext = async (data: DeepPartial<LocalStorage>) => {
  const ctx = await getLocalStorage();
  const { storage } = ctx;

  let isUpdate = false;

  await onBeforeUpdateContext(ctx, data);

  const conf = {} as DeepPartial<LocalStorage>

  if (data.config) {
    isUpdate = true
    delete data.config.prefs;
    delete data.config.action?.fastInject;
    conf.config = data.config;
  }

  if (data.policies?.whitelist?.length !== 0 || (data as any)?.whitelist?.length !== 0) {
    isUpdate = true
    conf.policies = {
      ...conf.policies,
      whitelist: domainMergeDedup(
        storage.policies.whitelist,
        data.policies?.whitelist,
        (data as any).whitelist,
      ),
    }
  }

  if (data.policies?.blacklist?.length !== 0 || (data as any)?.blacklist?.length !== 0) {
    isUpdate = true
    conf.policies = {
      ...conf.policies,
      blacklist: domainMergeDedup(
        storage.policies.blacklist,
        data.policies?.blacklist,
        (data as any).blacklist,
      ),
    }
  }

  if (data.policies?.isBlacklistMode != null && storage.policies.isBlacklistMode !== data.policies.isBlacklistMode) {
    isUpdate = true
    conf.policies = {
      ...conf.policies,
      isBlacklistMode: data.policies.isBlacklistMode
    }
  }

  if (data.profiles && Array.isArray(data.profiles)) {
    isUpdate = true
    conf.profiles = data.profiles as any
  }

  if (isUpdate) {
    await updateContext(conf)
  }

  return storage;
}

/**
 * 初始化之后执行
 */
const onAfterInit = async ({ storage }: LocalStorageContext) => {
  if (storage.config.fp.other.dnsPrefetch?.type === HookType.disabled) {
    setDnsPrefetchPolicy(true).catch(() => { })
  }

  const webrtcMode = storage.config.fp.other.webrtc
  if (webrtcMode.type === HookType.enabled) {
    await setWebRTCPolicy({})
  }
}

/**
 * 更新配置前执行
 * @param obj 新配置
 */
const onBeforeUpdateContext = async ({ storage }: LocalStorageContext, obj: DeepPartial<LocalStorage>) => {
  /** 日志等级 */
  const logLevel = obj.config?.prefs?.logLevel;
  if (logLevel && logLevel !== storage.config.prefs.logLevel) {
    logManager.setLevel(logLevel);
  }

  /** WebRTC */
  const webrtcNext = obj.config?.fp?.other?.webrtc;
  if (webrtcNext && webrtcNext.type !== storage.config.fp.other.webrtc.type) {
    const fallbackFn = () => {
      if (webrtcNext.type !== HookType.default) {
        webrtcNext.type = HookType.disabled;
      }
    }
    if (webrtcNext.type === HookType.enabled) {
      await setWebRTCPolicy({}).catch(fallbackFn);
    } else {
      await setWebRTCPolicy().catch(fallbackFn);
    }
  }

  /** DNS 预取 */
  const dnsPrefetchNext = obj.config?.fp?.other?.dnsPrefetch;
  if (dnsPrefetchNext && dnsPrefetchNext.type !== storage.config.fp.other.dnsPrefetch?.type) {
    await setDnsPrefetchPolicy(dnsPrefetchNext.type === HookType.disabled).catch(() => {
      dnsPrefetchNext.type = HookType.default;
    });
  }
}

/**
 * 更新配置
 */
const onUpdateContext = async (_: LocalStorageContext, prev?: DeepPartial<LocalStorage>, next?: DeepPartial<LocalStorage>) => {
  await saveContextToLocalStorage()
  reRegisterScript()
  reRequestHeader()
  reIpInfoAlarm(prev, next)
  reActionIcon(next?.config?.enable !== false)
}