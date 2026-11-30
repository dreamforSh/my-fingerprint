import { getLocalStorage, updateContext } from "./storage";
import { getCspSync } from "./csp";
import { coreInject } from "@/core/output";
import { logManager } from '@/utils/log';

const logger = logManager.createLogger(__LOG_PREFIX_FILE_PATH__);

// // @ts-ignore
// import contentSrc from '@/scripts/content?script&module'

const REG_ID = 'core'
let mScriptCode: string | undefined = undefined

export const hasUserScripts = () => {
  try {
    if (chrome.userScripts) {
      chrome.userScripts.getScripts();
      return true;
    }
    return false;
  } catch (_) {
    return false
  }
}

/**
 * 确保 FastInject 配置正确，返回是否启用
 */
export const ensureFastInject = (storage: LocalStorage) => {
  if (!hasUserScripts()) {
    if (storage.config.action.fastInject) {
      // 若配置不同步则更新
      updateContext({ config: { action: { fastInject: false } } })
    }
    return false;
  }
  return storage.config.action.fastInject;
}

/**
 * 注入页面的配置：只保留核心脚本需要的字段
 * 不含出口 IP 缓存（真实 IP）、订阅地址、自定义预设与界面偏好，
 * 页面即使设法取得注入参数（如兼容模式下页面脚本先于注入运行）也拿不到这些信息，同时减小每个框架注入的脚本体积
 */
export const toInjectStorage = (storage: LocalStorage) => {
  const { config } = storage
  return {
    version: storage.version,
    channel: storage.channel,
    policies: storage.policies,
    config: {
      enable: config.enable,
      seed: config.seed,
      fp: config.fp,
      action: {
        fonts: config.action.fonts,
        cloudflare: config.action.cloudflare,
      },
      prefs: {
        logLevel: config.prefs.logLevel,
      },
    },
  }
}

/**
 * 注入脚本（兼容模式）
 */
export const injectScript = async (tabId: number, storage: LocalStorage, tabUrl?: string, frameId?: number) => {
  if (!storage.config.enable || ensureFastInject(storage)) return;
  logger.debug('injectScript in compatibility mode:', tabId, frameId, storage);
  const workerBlob = getCspSync(tabId, frameId ?? 0, tabUrl)
  const target: chrome.scripting.InjectionTarget = frameId != null
    ? { tabId, frameIds: [frameId] }
    : { tabId, allFrames: true }
  /* 注入脚本 */
  await chrome.scripting.executeScript({
    target,
    world: 'MAIN',
    injectImmediately: true,
    /* 核心脚本只读取 toInjectStorage 保留的字段 */
    args: [{ storage: toInjectStorage(storage) as unknown as LocalStorage, workerBlob }],
    func: coreInject,
  }).catch(() => { })
}

/**
 * 获取脚本文本
 */
const getRegScriptCode = (storage: LocalStorage) => {
  if (!mScriptCode) mScriptCode = coreInject.toString();
  return `(function(fun){fun({fun,storage:${JSON.stringify(toInjectStorage(storage))}});})(${mScriptCode});`
}

let regQueue: Promise<unknown> = Promise.resolve()

/** 已注册的脚本源码；注入内容未变化（如只改了界面偏好、订阅地址）时跳过重新注册 */
let mRegisteredCode: string | undefined

const doRegisterScript = async () => {
  const { storage } = await getLocalStorage()
  if (!ensureFastInject(storage)) return;

  logger.debug('update injectScript in fast mode:', storage);
  if (storage.config.enable) {
    const code = getRegScriptCode(storage)
    if (code === mRegisteredCode) {
      /* 确认脚本仍处于注册状态（权限被撤销再授予等情况下浏览器可能已清除） */
      const exists = await chrome.userScripts.getScripts({ ids: [REG_ID] }).then((v) => v.length > 0).catch(() => false)
      if (exists) return;
    }
    const baseScript: chrome.userScripts.RegisteredUserScript = {
      id: REG_ID,
      allFrames: true,
      runAt: 'document_start',
      world: 'MAIN',
      matches: ["<all_urls>"],
      js: [{ code }],
    }
    const withOriginFallback = [{
      ...baseScript,
      matchOriginAsFallback: true,
    } as chrome.userScripts.RegisteredUserScript]
    const fallbackScripts = [baseScript]

    const applyScripts = async (scripts: chrome.userScripts.RegisteredUserScript[]) => {
      try {
        await chrome.userScripts.update(scripts)
      } catch (_) {
        await chrome.userScripts.register(scripts)
      }
    }

    try {
      await applyScripts(withOriginFallback)
      mRegisteredCode = code
    } catch (_) {
      await applyScripts(fallbackScripts).then(() => {
        mRegisteredCode = code
      }).catch((e) => {
        logger.warn('reRegisterScript failed:', e)
      })
    }
  } else {
    mRegisteredCode = undefined
    await chrome.userScripts.unregister({ ids: [REG_ID] }).catch(() => { });
  }
}

/**
 * 注册脚本（快速注入模式，串行化以避免并发 update/register 抛出重复 ID 异常）
 */
export const reRegisterScript = () => {
  const task = regQueue.then(doRegisterScript)
  regQueue = task.catch(() => { })
  return task
}
