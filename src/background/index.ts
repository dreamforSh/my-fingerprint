import {
  getLocalStorage, importContext, initLocalStorage, sanitizeExternalConfig, sanitizeExternalPolicies, sanitizeExternalProfiles,
  updateContext,
} from "./storage";
import { removeBadge, setBadgeContent, setBadgeWhitelist } from "./badge";
import { ensureFastInject, hasUserScripts, injectScript, reRegisterScript } from './script';
import { existParentDomain, tryUrl } from "@/utils/base";
import { reRequestHeader } from "./request";
import { logManager } from '@/utils/log';
import { removeBrowsingData } from "./browsing-data";
import { reIpInfo, reIpInfoAlarm } from "./ip-info";
import { checkDnsLeak } from "./dns-leak";
import { getCsp, getCspSync, watchCsp } from "./csp";
import { timeoutSignal } from "@/utils/net";

watchCsp()

const logger = logManager.createLogger(__LOG_PREFIX_FILE_PATH__);

const VERSION_CACHE_KEY = 'version:latest'
const VERSION_CACHE_TTL = 6 * 60 * 60 * 1000

/**
 * 获取最新版本号
 * 结果缓存在 storage.session 中（Service Worker 被回收后仍有效），避免每次打开弹窗都请求 GitHub API 触发限流
 */
const getNewVersion = async (): Promise<string | undefined> => {
  try {
    const cached = (await chrome.storage.session.get(VERSION_CACHE_KEY))[VERSION_CACHE_KEY]
    if (cached && typeof cached.version === 'string' && Date.now() - cached.at < VERSION_CACHE_TTL) {
      return cached.version
    }
  } catch (_) { }

  const res = await fetch('https://api.github.com/repos/dreamforSh/my-fingerprint/releases/latest', {
    signal: timeoutSignal(),
  })
  if (!res.ok) {
    throw new Error(res.statusText || `HTTP ${res.status}`)
  }
  const data = await res.json()
  if (typeof data?.tag_name !== 'string' || !data.tag_name) return undefined
  const version: string = data.tag_name
  logger.info('getNewVersion fetched version:', version)
  chrome.storage.session.set({ [VERSION_CACHE_KEY]: { version, at: Date.now() } }).catch(() => { })
  return version
}

/**
 * 初次启动扩展时触发（浏览器更新、扩展更新触发）
 */
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install" || reason === "update") {
    /* 扩展更新时定时任务可能被清除，需要重新同步 IP 自动配置的定时器 */
    initLocalStorage().then(() => reIpInfoAlarm()).catch((e) => {
      logger.warn('onInstalled init failed:', e)
    })
  }
});

/**
 * 重启浏览器触发
 */
chrome.runtime.onStartup.addListener(() => {
  initLocalStorage().then(() => reIpInfoAlarm()).catch((e) => {
    logger.warn('onStartup init failed:', e)
  })
});

/**
 * 消息处理
 */
chrome.runtime.onMessage.addListener(((msg, sender, sendResponse) => {
  logger.debug('chrome.runtime.onMessage received:', msg)
  switch (msg?.type) {
    case 'storage.import': {
      if (!msg.storage) {
        logger.warn('storage.import failed: message storage is empty')
        sendResponse<'storage.import'>({
          ok: false,
          message: 'message storage is empty'
        })
        return false
      }

      importContext(msg.storage).then((storage) => {
        logger.debug('storage.import successful')
        sendResponse<'storage.import'>({
          ok: true,
          storage,
        })
      }).catch((e) => {
        logger.warn('storage.import failed:', e)
        sendResponse<'storage.import'>({
          ok: false,
          message: e?.message ?? String(e),
        })
      })
      return true
    }
    case 'config.get': {
      getLocalStorage().then(({ storage }) => {
        sendResponse<'config.get'>(storage.config)
      }).catch(() => {
        sendResponse<'config.get'>(undefined)
      })
      return true
    }
    case 'config.set': {
      /* 弹窗只发送变化的字段；按默认配置的结构过滤，异常值不会写入存储 */
      const config = sanitizeExternalConfig(msg.config)
      if (!config) {
        sendResponse<'config.set'>(undefined)
        return false
      }
      updateContext({ config }).catch((e) => {
        logger.warn('config.set failed:', e)
      }).finally(() => {
        sendResponse<'config.set'>(undefined)
      })
      return true
    }
    case 'policies.set': {
      const policies = sanitizeExternalPolicies(msg.policies)
      if (!policies) {
        sendResponse<'policies.set'>(undefined)
        return false
      }
      updateContext({ policies }).catch((e) => {
        logger.warn('policies.set failed:', e)
      }).finally(() => {
        sendResponse<'policies.set'>(undefined)
      })
      return true
    }
    case 'profiles.set': {
      if (!Array.isArray(msg.profiles)) {
        sendResponse<'profiles.set'>(undefined)
        return false
      }
      updateContext({ profiles: sanitizeExternalProfiles(msg.profiles) }).catch((e) => {
        logger.warn('profiles.set failed:', e)
      }).finally(() => {
        sendResponse<'profiles.set'>(undefined)
      })
      return true
    }
    case 'version.latest': {
      getNewVersion().then((version) => {
        sendResponse<'version.latest'>(version)
      }).catch(() => {
        sendResponse<'version.latest'>(undefined)
      })
      return true
    }
    case 'site.cleanup': {
      removeBrowsingData(msg.scope, msg.urls).then(() => {
        logger.info(`site.cleanup ${msg.scope} successful: ${msg.urls}`)
        sendResponse<'site.cleanup'>({ ok: true, scope: msg.scope })
      }).catch((e) => {
        logger.error('site.cleanup failed: ', e)
        sendResponse<'site.cleanup'>({ ok: false, scope: msg.scope, message: e?.message })
      })
      return true
    }
    case 'api.check': {
      if (msg.api === 'userScripts') {
        const available = hasUserScripts()
        if (available) {
          logger.debug('api.check: userScripts API available')
        }
        sendResponse<'api.check'>(available)
      }
      return false
    }
    case 'badge.set': {
      const tabId = sender.tab?.id
      if (tabId == null) return;
      setBadgeContent(tabId, msg.text, msg.level)
      return false;
    }
    case 'ip.refresh': {
      reIpInfo().then((v) => {
        sendResponse<'ip.refresh'>(v)
      }).catch((e) => {
        logger.warn('ip.refresh failed:', e)
        sendResponse<'ip.refresh'>(undefined)
      })
      return true
    }
    case 'dns.check': {
      checkDnsLeak().then((v) => {
        sendResponse<'dns.check'>(v)
      }).catch((e) => {
        logger.warn('dns.check failed:', e)
        sendResponse<'dns.check'>(undefined)
      })
      return true
    }
    case 'csp.get': {
      const tabId = sender.tab?.id
      const frameId = sender.frameId ?? 0
      Promise.all([
        getLocalStorage().catch(() => undefined),
        (tabId != null && sender.url) ? getCsp(tabId, frameId, sender.url) : Promise.resolve({ known: false, restrictive: true }),
      ]).then(([ctx, csp]) => {
        sendResponse<'csp.get'>({
          ...csp,
          channelId: ctx?.storage?.channel?.id,
        })
      }).catch(() => {
        /* 未知时按限制处理：不把 URL Worker 换成 blob Worker */
        sendResponse<'csp.get'>({ known: false, restrictive: true })
      })
      return true
    }
  }
}) as BackgroundMessage.Listener)

/**
 * 监听tab变化
 */
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading') {
    const { storage } = await getLocalStorage()

    logger.debug('chrome.tabs.onUpdated:', tab.title || tab.url || tab.id);
    logger.debug('injectScript with storage:', storage)

    // 兼容模式注入，内部判断是否需要注入
    injectScript(tabId, storage, tab.url)

    const hostname = (tab.url ? tryUrl(tab.url) : undefined)?.hostname

    // 进入或离开名单内的站点时，更新请求头的标签页列表
    reRequestHeader({ id: tabId, hostname })

    if (hostname && storage.config.enable && !storage.policies.isBlacklistMode && existParentDomain(storage.policies.whitelist, hostname)) {
      logger.debug('in whitelist mode', hostname);
      setBadgeWhitelist(tabId)
    } else {
      removeBadge(tabId)
    }
  }
});

/**
 * 监听tab关闭
 */
chrome.tabs.onRemoved.addListener((tabId) => {
  reRequestHeader({ id: tabId })
  removeBadge(tabId)
})

/**
 * 导航提交时立即注入子框架（兼容模式）或主动推送当前框架 CSP（快速注入模式，消除冷启动拉取延迟）
 */
chrome.webNavigation.onCommitted.addListener(async (details) => {
  if (details.tabId < 0) return;
  const { storage } = await getLocalStorage()
  if (!storage.config.enable) return;

  if (!ensureFastInject(storage)) {
    injectScript(details.tabId, storage, details.url, details.frameId)
    return;
  }

  const channelId = storage.channel?.id
  const workerBlob = getCspSync(details.tabId, details.frameId, details.url)
  if (channelId && workerBlob) {
    chrome.tabs.sendMessage(details.tabId, {
      type: 'csp.push',
      channelId,
      workerBlob,
    } as TabMessage.ParamByType<'csp.push'>, {
      frameId: details.frameId,
    }).catch(() => { })
  }
})

/**
 * 监听权限添加
 */
chrome.permissions.onAdded.addListener((perms) => {
  logger.info('chrome.permissions.onAdded triggered:', perms)
  if (perms.permissions?.includes('userScripts')) {
    reRegisterScript()
  }
})

/**
 * 定时器
 */
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'ip-auto-config') {
    reIpInfo().catch((e) => logger.warn('ip-auto-config failed:', e))
  }
})