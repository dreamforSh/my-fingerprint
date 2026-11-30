import { getLocalStorage } from "./storage"
import { HookType } from '@/types/enum'
import { isDefaultMode } from "@/utils/storage"
import { logManager } from '@/utils/log';
import { getBrowserInfo } from "@/utils/browser";
import { CF_CHALLENGE_HOSTS } from "@/core/cloudflare";
import { existParentDomain, resolveLanguagesBySeed, tryUrl } from "@/utils/base";
import { domainDedup } from "@/utils/url";

const logger = logManager.createLogger(__LOG_PREFIX_FILE_PATH__);

type RuleHeader = chrome.declarativeNetRequest.ModifyHeaderInfo

const BASE_RULE_START_ID = 1
const BASE_RULE_MAX_COUNT = 16
const CF_REQUEST_RULE_ID = 20
const CF_INITIATOR_RULE_ID = 21
const CF_PATH_RULE_ID = 22
const ACCEPT_CH_RULE_START_ID = 100
const MAX_ACCEPT_CH_DOMAINS = 64

const STATIC_RULE_IDS = [
  ...Array.from({ length: BASE_RULE_MAX_COUNT }, (_, i) => BASE_RULE_START_ID + i),
  CF_REQUEST_RULE_ID,
  CF_INITIATOR_RULE_ID,
  CF_PATH_RULE_ID,
  ...Array.from({ length: MAX_ACCEPT_CH_DOMAINS * 3 }, (_, i) => ACCEPT_CH_RULE_START_ID + i),
]

const MEMORY = {
  browser: getBrowserInfo(),
}

/**
 * 所有受管的高熵 Client Hints 请求头（小写键 -> 标准请求头名）
 */
const HIGH_ENTROPY_CH_HEADERS: Record<string, string> = {
  'sec-ch-ua-arch': 'Sec-Ch-Ua-Arch',
  'sec-ch-ua-bitness': 'Sec-Ch-Ua-Bitness',
  'sec-ch-ua-platform-version': 'Sec-Ch-Ua-Platform-Version',
  'sec-ch-ua-model': 'Sec-Ch-Ua-Model',
  'sec-ch-ua-form-factors': 'Sec-Ch-Ua-Form-Factors',
  'sec-ch-ua-full-version': 'Sec-Ch-Ua-Full-Version',
  'sec-ch-ua-full-version-list': 'Sec-Ch-Ua-Full-Version-List',
  'sec-ch-ua-wow64': 'Sec-Ch-Ua-Wow64',
}

/** 当前会话中服务端通过 Accept-CH 明确请求过的高熵头（域名 -> 小写头集合） */
const acceptChByDomain = new Map<string, Set<string>>()

/**
 * 解析服务端响应头 Accept-CH 中属于 UA Client Hints 的高熵头
 */
export const parseAcceptCh = (headerValue?: string | null): string[] => {
  if (!headerValue) return []
  const out: string[] = []
  for (const raw of headerValue.split(',')) {
    const token = raw.split(';')[0].trim().toLowerCase()
    if (token && token in HIGH_ENTROPY_CH_HEADERS && !out.includes(token)) {
      out.push(token)
    }
  }
  return out
}

/**
 * 记录站点通过 Accept-CH 协商的高熵 Client Hints，并在发生变化时刷新规则
 */
export const recordAcceptCh = (hostname: string, headerValue?: string | null) => {
  if (!hostname) return
  const tokens = parseAcceptCh(headerValue)
  if (tokens.length === 0) return

  const host = hostname.toLowerCase()
  let set = acceptChByDomain.get(host)
  let changed = false
  if (!set) {
    if (acceptChByDomain.size >= MAX_ACCEPT_CH_DOMAINS) {
      const oldest = acceptChByDomain.keys().next().value
      if (oldest) acceptChByDomain.delete(oldest)
    }
    set = new Set()
    acceptChByDomain.set(host, set)
    changed = true
  } else {
    // 刷新 LRU 顺序
    acceptChByDomain.delete(host)
    acceptChByDomain.set(host, set)
  }

  for (const t of tokens) {
    if (!set.has(t)) {
      set.add(t)
      changed = true
    }
  }

  if (changed) {
    reRequestHeader()
  }
}

const isHookNetRequest = (storage: LocalStorage) => {
  const fp = storage.config.fp
  return !isDefaultMode([
    fp.navigator.clientHints,
    fp.navigator.languages,
  ])
}

type UaHeaderBundle = {
  /** 所有协议（HTTP/HTTPS）均发送的 User-Agent 头 */
  common: RuleHeader[]
  /** 仅在 HTTPS 上默认发送的低熵 Client Hints + 移除未协商的高熵头（防止浏览器持久化缓存泄露真实值） */
  httpsBase: RuleHeader[]
  /** 按小写名称索引的高熵 Client Hints 值，仅在站点发送 Accept-CH 后下发 */
  highEntropyValues: Record<string, string>
}

const genUaHeaderBundle = ({ config }: LocalStorage): UaHeaderBundle => {
  const empty: UaHeaderBundle = { common: [], httpsBase: [], highEntropyValues: {} }
  const uaMode = config.fp.navigator.clientHints
  if (uaMode.type !== HookType.value || !uaMode.value) return empty;

  const { ua, uaData } = uaMode.value;
  if (ua == null && uaData == null) return empty;

  const common: RuleHeader[] = []
  if (ua?.userAgent != null) {
    common.push({
      header: "User-Agent",
      operation: "set" as chrome.declarativeNetRequest.HeaderOperation,
      value: ua.userAgent,
    })
  }

  if (!uaData) return { ...empty, common }

  const fullVersionList = uaData.versions ?? [];
  const brands = fullVersionList.map(v => ({
    ...v,
    version: v.version?.split('.')[0] ?? ''
  }))

  const setHeader = (header: string, value?: string): RuleHeader | undefined => (
    value == null ? undefined : {
      header,
      operation: "set" as chrome.declarativeNetRequest.HeaderOperation,
      value,
    }
  )

  const lowEntropy = [
    setHeader("Sec-Ch-Ua", brands.map((b) => `"${b.brand}";v="${b.version}"`).join(", ")),
    setHeader("Sec-Ch-Ua-Mobile", uaData.mobile ? "?1" : "?0"),
    setHeader("Sec-Ch-Ua-Platform", uaData.platform != null ? `"${uaData.platform}"` : undefined),
  ].filter(Boolean) as RuleHeader[]

  const removeHighEntropy: RuleHeader[] = Object.values(HIGH_ENTROPY_CH_HEADERS).map((header) => ({
    header,
    operation: "remove" as chrome.declarativeNetRequest.HeaderOperation,
  }))

  const highEntropyValues: Record<string, string> = {}
  if (uaData.arch != null) highEntropyValues['sec-ch-ua-arch'] = `"${uaData.arch}"`
  if (uaData.bitness != null) highEntropyValues['sec-ch-ua-bitness'] = `"${uaData.bitness}"`
  if (uaData.platformVersion != null) highEntropyValues['sec-ch-ua-platform-version'] = `"${uaData.platformVersion}"`
  if (uaData.model != null) highEntropyValues['sec-ch-ua-model'] = `"${uaData.model}"`
  if (Array.isArray(uaData.formFactors)) {
    highEntropyValues['sec-ch-ua-form-factors'] = uaData.formFactors.map(v => `"${v}"`).join(", ")
  }
  if (uaData.uaFullVersion != null) highEntropyValues['sec-ch-ua-full-version'] = `"${uaData.uaFullVersion}"`
  if (fullVersionList.length > 0) {
    highEntropyValues['sec-ch-ua-full-version-list'] = fullVersionList.map((b) => `"${b.brand}";v="${b.version}"`).join(", ")
  }
  highEntropyValues['sec-ch-ua-wow64'] = uaData.wow64 ? "?1" : "?0"

  return {
    common,
    httpsBase: [...lowEntropy, ...removeHighEntropy],
    highEntropyValues,
  }
}

const genLanguageRules = ({ config }: LocalStorage): readonly RuleHeader[] => {
  const langsMode = config.fp.navigator.languages

  let langs: readonly string[] | undefined
  if (langsMode.type === HookType.value) {
    langs = langsMode.value
  } else if (langsMode.type === HookType.browser) {
    langs = resolveLanguagesBySeed(config.seed.browser)
  } else if (langsMode.type === HookType.global) {
    langs = resolveLanguagesBySeed(config.seed.global)
  } else {
    return []
  }

  const res: RuleHeader[] = []

  if (langs?.length) {
    const [first, ...rest] = langs
    const weighted = rest.map((lang, i) => {
      const qTenths = Math.max(1, 9 - i)
      return `${lang};q=0.${qTenths}`
    })
    res.push({
      header: "Accept-Language",
      operation: "set" as chrome.declarativeNetRequest.HeaderOperation,
      value: [first, ...weighted].join(","),
    })
  }

  logger.debug('genLanguageRules:', res)

  return res;
}

/**
 * Cloudflare 验证兼容：验证组件（及开启 sitePages 时站点的 5 秒盾接口）不改写请求头
 * 组件与验证页内不注入脚本，若请求头仍被改写，User-Agent / Client Hints / Accept-Language
 * 会与页面内的 navigator 不一致，导致验证循环失败（如 Turnstile 300010）
 * allow 规则优先级最高（priority: 3），使改写规则对这些请求失效
 */
const genCloudflareRules = (
  { config }: LocalStorage,
  resourceTypes: chrome.declarativeNetRequest.ResourceType[],
): chrome.declarativeNetRequest.Rule[] => {
  if (config.action.cloudflare?.enable === false) return [];
  const action = { type: "allow" as chrome.declarativeNetRequest.RuleActionType }
  const rules: chrome.declarativeNetRequest.Rule[] = [
    /* 发往验证组件主机的请求（iframe 文档、组件接口） */
    {
      id: CF_REQUEST_RULE_ID,
      priority: 3,
      action,
      condition: { resourceTypes, requestDomains: [...CF_CHALLENGE_HOSTS] },
    },
    /* 验证组件主机发起的请求 */
    {
      id: CF_INITIATOR_RULE_ID,
      priority: 3,
      action,
      condition: { resourceTypes, initiatorDomains: [...CF_CHALLENGE_HOSTS] },
    },
  ]
  /*
   * 站点自身域名下的 Cloudflare 验证平台脚本与回传接口（5 秒盾 / 内嵌 Turnstile）
   * 该路径任何站点都能自行提供，放行会让站点拿到真实的 UA / Client Hints / Accept-Language，仅在用户开启 sitePages 时放行
   */
  if (config.action.cloudflare?.sitePages === true) {
    rules.push({
      id: CF_PATH_RULE_ID,
      priority: 3,
      action,
      condition: { resourceTypes, urlFilter: "*/cdn-cgi/challenge-platform/*" },
    })
  }
  return rules
}

/**
 * 删除全部受管的请求头规则
 */
const removeRules = async () => {
  return await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: STATIC_RULE_IDS,
  }).catch(() => { })
}

type TabState = {
  id: number
  /** 顶层页面的主机名，为空表示标签页已关闭或页面没有主机名 */
  hostname?: string
}

type PersistedReqState = {
  tabIds: number[]
  lastBlacklistMode?: boolean
  acceptCh: [string, string[]][]
}

const REQ_SESSION_KEY = 'req:state'

let trackedTabIds = new Set<number>()
let lastBlacklistMode: boolean | undefined = undefined
let stateHydrated = false
let queue: Promise<unknown> = Promise.resolve()

const persistReqState = () => {
  const payload: PersistedReqState = {
    tabIds: [...trackedTabIds],
    lastBlacklistMode,
    acceptCh: [...acceptChByDomain.entries()].map(([k, v]) => [k, [...v]]),
  }
  chrome.storage.session.set({ [REQ_SESSION_KEY]: payload }).catch(() => { })
}

/**
 * Service Worker 从休眠中唤醒时恢复标签页追踪列表与已协商的 Accept-CH 域名
 */
const ensureReqStateHydrated = async (isBlacklistMode: boolean, blacklist: string[], whitelist: string[]) => {
  if (stateHydrated) return
  stateHydrated = true
  try {
    const raw = await chrome.storage.session.get(REQ_SESSION_KEY)
    const saved = raw?.[REQ_SESSION_KEY] as PersistedReqState | undefined
    if (saved) {
      trackedTabIds = new Set(Array.isArray(saved.tabIds) ? saved.tabIds : [])
      lastBlacklistMode = saved.lastBlacklistMode
      if (Array.isArray(saved.acceptCh)) {
        for (const [domain, tokens] of saved.acceptCh) {
          if (!domain || !Array.isArray(tokens)) continue
          let set = acceptChByDomain.get(domain)
          if (!set) {
            if (acceptChByDomain.size >= MAX_ACCEPT_CH_DOMAINS) break
            set = new Set()
            acceptChByDomain.set(domain, set)
          }
          for (const t of tokens) set.add(t)
        }
      }
      return
    }
  } catch (_) { }

  /* 会话首次尚未保存状态时，扫描当前已打开的标签页建立基准 */
  lastBlacklistMode = isBlacklistMode
  const targetList = isBlacklistMode ? blacklist : whitelist
  if (targetList.length > 0 && chrome.tabs?.query) {
    try {
      const tabs = await chrome.tabs.query({})
      for (const t of tabs) {
        if (t.id == null || !t.url) continue
        const host = tryUrl(t.url)?.hostname
        if (host && existParentDomain(targetList, host)) {
          trackedTabIds.add(t.id)
        }
      }
    } catch (_) { }
  }
  persistReqState()
}

/**
 * 刷新请求头
 * @param tab 发生导航或被关闭的标签页，用于维护标签页级别的生效/排除列表
 */
export const reRequestHeader = (tab?: TabState) => {
  /* 串行执行，避免并发读写 SessionRules 时丢失标签页 */
  const task = queue.then(() => updateRules(tab))
  queue = task.catch(() => { })
  return task
}

/**
 * 根据黑白名单策略构造规则条件列表（消除 main_frame 首包导航竞态）
 * - main_frame 按目标站点 requestDomains / excludedRequestDomains 匹配，不依赖导航后才就绪的 tabIds
 * - 子资源与子框架同时结合 initiatorDomains 与 tabIds
 */
const buildPolicyConditions = (
  isBlacklistMode: boolean,
  blacklist: string[],
  whitelist: string[],
  tabIds: Set<number>,
  allTypes: chrome.declarativeNetRequest.ResourceType[],
): chrome.declarativeNetRequest.RuleCondition[] => {
  const MAIN = chrome.declarativeNetRequest.ResourceType.MAIN_FRAME
  const mainTypes = [MAIN]
  const subTypes = allTypes.filter(t => t !== MAIN)

  if (isBlacklistMode) {
    if (blacklist.length === 0) return []
    const conditions: chrome.declarativeNetRequest.RuleCondition[] = [
      { resourceTypes: mainTypes, requestDomains: [...blacklist] },
      { resourceTypes: subTypes, initiatorDomains: [...blacklist] },
    ]
    if (tabIds.size > 0) {
      conditions.push({ resourceTypes: subTypes, tabIds: [...tabIds] })
    }
    return conditions
  }

  if (whitelist.length === 0) {
    return [{
      resourceTypes: allTypes,
      excludedTabIds: tabIds.size > 0 ? [...tabIds] : undefined,
    }]
  }

  return [
    {
      resourceTypes: mainTypes,
      excludedRequestDomains: [...whitelist],
    },
    {
      resourceTypes: subTypes,
      excludedInitiatorDomains: [...whitelist],
      excludedTabIds: tabIds.size > 0 ? [...tabIds] : undefined,
    },
  ]
}

const updateRules = async (tab?: TabState) => {
  const { storage } = await getLocalStorage()
  const isBlacklistMode = storage.policies.isBlacklistMode
  const blacklist = domainDedup(storage.policies.blacklist)
  const whitelist = domainDedup(storage.policies.whitelist)

  await ensureReqStateHydrated(isBlacklistMode, blacklist, whitelist)

  if (lastBlacklistMode !== isBlacklistMode) {
    trackedTabIds = new Set()
    lastBlacklistMode = isBlacklistMode
    const targetList = isBlacklistMode ? blacklist : whitelist
    if (targetList.length > 0 && chrome.tabs?.query) {
      try {
        const tabs = await chrome.tabs.query({})
        for (const t of tabs) {
          if (t.id == null || !t.url) continue
          const host = tryUrl(t.url)?.hostname
          if (host && existParentDomain(targetList, host)) {
            trackedTabIds.add(t.id)
          }
        }
      } catch (_) { }
    }
  }

  if (tab) {
    const hit = !!tab.hostname && existParentDomain(isBlacklistMode ? blacklist : whitelist, tab.hostname)
    if (hit === trackedTabIds.has(tab.id)) {
      persistReqState()
      return
    }
    hit ? trackedTabIds.add(tab.id) : trackedTabIds.delete(tab.id)
  }

  persistReqState()

  if (!storage.config.enable || !isHookNetRequest(storage)) {
    return await removeRules()
  }

  const fullUaBundle = genUaHeaderBundle(storage)
  const uaBundle = MEMORY.browser.name === 'firefox'
    ? { common: fullUaBundle.common, httpsBase: [], highEntropyValues: {} as Record<string, string> }
    : fullUaBundle
  const langRules = genLanguageRules(storage)
  const commonHeaders = [...uaBundle.common, ...langRules]
  const httpsBaseHeaders = uaBundle.httpsBase

  if (commonHeaders.length === 0 && httpsBaseHeaders.length === 0) {
    return await removeRules()
  }

  const resourceTypes = Object.values(chrome.declarativeNetRequest.ResourceType)
  const policyConditions = buildPolicyConditions(isBlacklistMode, blacklist, whitelist, trackedTabIds, resourceTypes)

  if (policyConditions.length === 0) {
    return await removeRules()
  }

  const addRules: chrome.declarativeNetRequest.Rule[] = []
  let nextBaseId = BASE_RULE_START_ID

  /* Priority 1：全协议基础头（User-Agent、Accept-Language） */
  if (commonHeaders.length > 0) {
    for (const cond of policyConditions) {
      addRules.push({
        id: nextBaseId++,
        priority: 1,
        condition: { ...cond },
        action: {
          type: "modifyHeaders" as chrome.declarativeNetRequest.RuleActionType,
          requestHeaders: commonHeaders,
        },
      })
    }
  }

  /* Priority 1：仅限 HTTPS 的默认低熵 Client Hints + 清理未协商高熵头 */
  if (httpsBaseHeaders.length > 0) {
    for (const cond of policyConditions) {
      addRules.push({
        id: nextBaseId++,
        priority: 1,
        condition: { ...cond, urlFilter: "|https://*" },
        action: {
          type: "modifyHeaders" as chrome.declarativeNetRequest.RuleActionType,
          requestHeaders: httpsBaseHeaders,
        },
      })
    }

    /* Priority 2：仅对已通过 Accept-CH 协商的 HTTPS 站点下发其所请求的高熵 Client Hints */
    let nextAcceptId = ACCEPT_CH_RULE_START_ID
    for (const [domain, tokens] of acceptChByDomain) {
      if (isBlacklistMode) {
        // 黑名单模式下：如果不在黑名单且当前没有黑名单标签页，跳过
        if (!existParentDomain(blacklist, domain) && trackedTabIds.size === 0) continue
      } else if (existParentDomain(whitelist, domain)) {
        continue
      }

      const headers: RuleHeader[] = []
      for (const token of tokens) {
        const header = HIGH_ENTROPY_CH_HEADERS[token]
        const value = uaBundle.highEntropyValues[token]
        if (header && value != null) {
          headers.push({
            header,
            operation: "set" as chrome.declarativeNetRequest.HeaderOperation,
            value,
          })
        }
      }
      if (headers.length === 0) continue

      for (const cond of policyConditions) {
        if (nextAcceptId >= ACCEPT_CH_RULE_START_ID + MAX_ACCEPT_CH_DOMAINS * 3) break
        // 若基础条件已指定 requestDomains（如黑名单 main_frame），取交集以精确限定当前协商域名
        if (cond.requestDomains && !existParentDomain(cond.requestDomains, domain)) continue
        addRules.push({
          id: nextAcceptId++,
          priority: 2,
          condition: {
            ...cond,
            urlFilter: "|https://*",
            requestDomains: [domain],
            excludedRequestDomains: undefined,
          },
          action: {
            type: "modifyHeaders" as chrome.declarativeNetRequest.RuleActionType,
            requestHeaders: headers,
          },
        })
      }
    }
  }

  /* Priority 3：Cloudflare 验证上下文放行 */
  addRules.push(...genCloudflareRules(storage, resourceTypes))

  logger.debug('reRequestHeader addRules:', addRules)

  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: STATIC_RULE_IDS,
    addRules,
  }).catch((e) => {
    logger.error('reRequestHeader updateSessionRules error:', e);
  })
}
