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
import {
  deepMergeConfig, isPlainObject, mergeProfiles, resolveSubscribeUrl, sanitizeConfigPatch, sanitizeProfiles,
} from "@/utils/config";
import { timeoutSignal } from "@/utils/net";

const logger = logManager.createLogger(__LOG_PREFIX_FILE_PATH__);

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
          sitePages: false,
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

let mTemplate: LocalStorageConfig | undefined

/**
 * 外部配置的校验模板（默认配置的结构）
 */
const configTemplate = () => (mTemplate ??= genDefaultLocalStorage().config)

/**
 * 过滤来自弹窗、导入或订阅的配置补丁，丢弃未知键与类型不符的值
 */
export const sanitizeExternalConfig = (patch: unknown): DeepPartial<LocalStorageConfig> | undefined => {
  const res = sanitizeConfigPatch(patch, configTemplate()) as DeepPartial<LocalStorageConfig> | undefined
  return res && Object.keys(res).length > 0 ? res : undefined
}

/**
 * 过滤来自弹窗或导入的自定义预设
 */
export const sanitizeExternalProfiles = (list: unknown): CustomProfile[] => {
  return sanitizeProfiles(list, configTemplate()) as CustomProfile[]
}

/**
 * 过滤来自弹窗的站点策略
 */
export const sanitizeExternalPolicies = (v: unknown): DeepPartial<LocalStoragePolicies> | undefined => {
  if (!isPlainObject(v)) return undefined
  const res: DeepPartial<LocalStoragePolicies> = {}
  if (Array.isArray(v.whitelist)) res.whitelist = v.whitelist.filter((d: unknown) => typeof d === 'string')
  if (Array.isArray(v.blacklist)) res.blacklist = v.blacklist.filter((d: unknown) => typeof d === 'string')
  if (typeof v.isBlacklistMode === 'boolean') res.isBlacklistMode = v.isBlacklistMode
  return Object.keys(res).length > 0 ? res : undefined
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

  /* set：已存配置同样按结构过滤，修复旧版本或错误导入写入的 null 等异常值 */
  const _config = deepMergeConfig(_default.config, sanitizeConfigPatch(_curr.config, _default.config))
  const _ipInfo = (_curr.config as any)?.input?.ipInfo
  if (isPlainObject(_ipInfo) && typeof _ipInfo.ip === 'string') {
    _config.input.ipInfo = _ipInfo as LocalStorageConfig['input']['ipInfo']
  }
  const _storage: LocalStorage = {
    version: _default.version,
    profiles: sanitizeProfiles(_curr.profiles, _default.config) as CustomProfile[],
    config: _config,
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

  const raw = storage.config.subscribe.url.trim()
  if (raw === '') return true;
  const url = resolveSubscribeUrl(raw, (path) => chrome.runtime.getURL(path))
  if (!url) {
    logger.warn('Pull config skipped: only https:// or bundled paths are allowed:', raw)
    return false;
  }

  /* 拉取内容 */
  const data = await fetch(url, { cache: 'no-store', signal: timeoutSignal() })
    .then(res => {
      if (!res.ok) throw new Error(res.statusText || `HTTP ${res.status}`)
      return res.json() as Promise<unknown>
    })
    .catch(e => logger.warn('Pull config failed:', e))

  if (!isPlainObject(data)) return false;

  /* 订阅拉取时不让远端模板覆盖用户当前填写的订阅地址 */
  if (isPlainObject(data.config)) {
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

type UpdateOptions = {
  /** 由后台内部（如 IP 自动配置）发起的更新，不再触发 IP 自动配置，避免循环 */
  internal?: boolean
}

let updateQueue: Promise<unknown> = Promise.resolve()

/**
 * 修改配置
 * 合并与落盘串行执行，避免并发更新时 prev 与合并结果交错；之后的副作用（重注册脚本、IP 自动配置等）在队列外执行：
 * IP 自动配置会再次调用 updateContext，放在队列内会互相等待
 */
export const updateContext = async (v: DeepPartial<LocalStorage>, opts?: UpdateOptions) => {
  const run = updateQueue.then(() => applyUpdate(v))
  updateQueue = run.catch(() => { })
  const res = await run
  await onUpdateContext(res.prev, res.next, opts)
  return res
}

const applyUpdate = async (v: DeepPartial<LocalStorage>) => {
  const ctx = await getLocalStorage()
  const storage = ctx.storage

  const prev: LocalStorage = JSON.parse(JSON.stringify(storage))

  await onBeforeUpdateContext(ctx, v);

  if (v.config) {
    storage.config = deepMergeConfig(storage.config, v.config)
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
      ...(typeof v.policies.isBlacklistMode === 'boolean' ? { isBlacklistMode: v.policies.isBlacklistMode } : {}),
      whitelist: nextWhitelist,
      blacklist: nextBlacklist,
    }
  }

  if (v.profiles) {
    storage.profiles = v.profiles as CustomProfile[]
  }

  await saveContextToLocalStorage()

  return {
    prev, next: storage,
  }
}

const stringList = (v: unknown): string[] => Array.isArray(v) ? v.filter((d) => typeof d === 'string') : []

/**
 * 导入配置（文件导入与订阅）
 * 全部字段按默认配置的结构校验；名单与预设合并而非替换
 */
export const importContext = async (data: unknown) => {
  const ctx = await getLocalStorage();
  const { storage } = ctx;
  if (!isPlainObject(data)) return storage;

  const conf = {} as DeepPartial<LocalStorage>

  const config = sanitizeExternalConfig(data.config)
  if (config) {
    delete config.prefs;
    delete config.action?.fastInject;
    if (Object.keys(config).length > 0) conf.config = config;
  }

  const policies = isPlainObject(data.policies) ? data.policies : {}
  const whitelist = [...stringList(policies.whitelist), ...stringList(data.whitelist)]
  if (whitelist.length > 0) {
    conf.policies = {
      ...conf.policies,
      whitelist: domainMergeDedup(storage.policies.whitelist, whitelist),
    }
  }

  const blacklist = [...stringList(policies.blacklist), ...stringList(data.blacklist)]
  if (blacklist.length > 0) {
    conf.policies = {
      ...conf.policies,
      blacklist: domainMergeDedup(storage.policies.blacklist, blacklist),
    }
  }

  if (typeof policies.isBlacklistMode === 'boolean' && storage.policies.isBlacklistMode !== policies.isBlacklistMode) {
    conf.policies = {
      ...conf.policies,
      isBlacklistMode: policies.isBlacklistMode
    }
  }

  const profiles = sanitizeExternalProfiles(data.profiles)
  if (profiles.length > 0) {
    conf.profiles = mergeProfiles(storage.profiles, profiles)
  }

  if (Object.keys(conf).length > 0) {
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
 * 更新配置之后执行
 * 等待 IP 自动配置完成后再返回：弹窗开关 IP 模块后会立即重新读取配置，需要拿到联网查询后的时区与语言
 */
const onUpdateContext = async (prev: LocalStorage, next: LocalStorage, opts?: UpdateOptions) => {
  reRegisterScript()
  reRequestHeader()
  reActionIcon(next.config.enable !== false)
  if (!opts?.internal) {
    await reIpInfoAlarm(prev, next).catch((e) => logger.warn('reIpInfoAlarm failed:', e))
  }
}