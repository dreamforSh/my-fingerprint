import { isRestrictiveForWorkers, stripFragment } from "@/core/csp";
import { tryUrl } from "@/utils/base";
import { logManager } from "@/utils/log";
import { recordAcceptCh } from "./request";

const logger = logManager.createLogger(__LOG_PREFIX_FILE_PATH__);

type CspRecord = {
  url: string
  restrictive: boolean
}

const SESSION_PREFIX = 'csp:'

/* 内存中的记录（键为 `${tabId}:${frameId}`）；Service Worker 被回收后从 storage.session 恢复 */
const records = new Map<string, CspRecord>()

const makeKey = (tabId: number, frameId: number) => `${tabId}:${frameId}`

/*
 * 批量写入 storage.session：页面含大量子框架（广告、嵌入组件）时，逐条写入会为每个框架响应触发一次存储 IO
 * 内存中的 records 始终是最新值，storage.session 只用于 Service Worker 被回收后恢复
 */
const pendingSet: Record<string, CspRecord> = {}
const pendingRemove = new Set<string>()
let flushTimer: ReturnType<typeof setTimeout> | undefined

const flushSession = () => {
  flushTimer = undefined
  const removes = [...pendingRemove]
  pendingRemove.clear()
  const sets: Record<string, CspRecord> = {}
  for (const k of Object.keys(pendingSet)) {
    sets[k] = pendingSet[k]
    delete pendingSet[k]
  }
  if (removes.length > 0) chrome.storage.session.remove(removes).catch(() => { })
  if (Object.keys(sets).length > 0) chrome.storage.session.set(sets).catch(() => { })
}

const scheduleFlush = () => {
  if (flushTimer === undefined) flushTimer = setTimeout(flushSession, 100)
}

const persistSet = (sessionKey: string, record: CspRecord) => {
  pendingRemove.delete(sessionKey)
  pendingSet[sessionKey] = record
  scheduleFlush()
}

const persistRemove = (sessionKeys: string[]) => {
  for (const k of sessionKeys) {
    delete pendingSet[k]
    pendingRemove.add(k)
  }
  scheduleFlush()
}

/**
 * 记录文档响应头中的 CSP 与 Accept-CH（只读，不修改响应）
 */
export const watchCsp = () => {
  chrome.webRequest.onHeadersReceived.addListener((details) => {
    if (details.tabId < 0) return;
    let restrictive = false
    let acceptCh: string | undefined

    for (const header of details.responseHeaders ?? []) {
      const name = header.name.toLowerCase()
      if (name === 'content-security-policy' || name === 'content-security-policy-report-only') {
        if (isRestrictiveForWorkers(header.value)) restrictive = true
      } else if (name === 'accept-ch' && header.value) {
        acceptCh = acceptCh ? `${acceptCh}, ${header.value}` : header.value
      }
    }

    if (acceptCh) {
      const parsed = tryUrl(details.url)
      if (parsed && parsed.protocol === 'https:') {
        recordAcceptCh(parsed.hostname, acceptCh)
      }
    }

    const key = makeKey(details.tabId, details.frameId)
    const record: CspRecord = { url: stripFragment(details.url), restrictive }

    /* 顶层文档导航时清理该标签页残留的旧子框架记录，防止长时间浏览无限占用内存与 storage.session 配额 */
    if (details.frameId === 0) {
      const prefix = `${details.tabId}:`
      const staleSessionKeys: string[] = []
      for (const k of records.keys()) {
        if (k !== key && k.startsWith(prefix)) {
          records.delete(k)
          staleSessionKeys.push(SESSION_PREFIX + k)
        }
      }
      if (staleSessionKeys.length > 0) {
        persistRemove(staleSessionKeys)
      }
    }

    records.set(key, record)
    persistSet(SESSION_PREFIX + key, record)
  }, { urls: ['<all_urls>'], types: ['main_frame', 'sub_frame'] }, ['responseHeaders'])

  chrome.tabs.onRemoved.addListener((tabId) => {
    const prefix = `${tabId}:`
    const sessionKeys: string[] = []
    for (const key of records.keys()) {
      if (key.startsWith(prefix)) {
        records.delete(key)
        sessionKeys.push(SESSION_PREFIX + key)
      }
    }
    if (sessionKeys.length > 0) {
      persistRemove(sessionKeys)
    }
  })
}

/**
 * 同步查询内存中的顶层/子框架 CSP（供兼容模式注入使用）
 */
export const getCspSync = (tabId: number, frameId: number, documentUrl?: string): 'allow' | 'deny' | undefined => {
  const record = records.get(makeKey(tabId, frameId))
  if (!record) return undefined
  if (documentUrl && record.url !== stripFragment(documentUrl)) return undefined
  return record.restrictive ? 'deny' : 'allow'
}

/**
 * 查询指定框架文档的 CSP 是否限制 Worker
 * 记录的地址与文档地址不一致（如缓存恢复、记录缺失）时视为未知
 */
export const getCsp = async (tabId: number, frameId: number, documentUrl: string) => {
  const key = makeKey(tabId, frameId)
  let record = records.get(key)
  if (!record) {
    const skey = SESSION_PREFIX + key
    record = (await chrome.storage.session.get(skey).catch(() => ({})) as Record<string, CspRecord>)[skey]
    if (record) records.set(key, record)
  }
  const known = !!record && record.url === stripFragment(documentUrl)
  logger.debug('getCsp', tabId, frameId, documentUrl, record)
  return { known, restrictive: known ? record!.restrictive : true }
}
