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
    args: [{ storage, workerBlob }],
    func: coreInject,
  }).catch(() => { })
}

/**
 * 获取脚本文本
 */
const getRegScriptCode = (storage: LocalStorage) => {
  if (!mScriptCode) mScriptCode = coreInject.toString();
  return `(function(fun){fun({fun,storage:${JSON.stringify(storage)}});})(${mScriptCode});`
}

let regQueue: Promise<unknown> = Promise.resolve()

const doRegisterScript = async () => {
  const { storage } = await getLocalStorage()
  if (!ensureFastInject(storage)) return;

  logger.debug('update injectScript in fast mode:', storage);
  if (storage.config.enable) {
    const baseScript: chrome.userScripts.RegisteredUserScript = {
      id: REG_ID,
      allFrames: true,
      runAt: 'document_start',
      world: 'MAIN',
      matches: ["<all_urls>"],
      js: [{ code: getRegScriptCode(storage) }],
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
    } catch (_) {
      await applyScripts(fallbackScripts).catch((e) => {
        logger.warn('reRegisterScript failed:', e)
      })
    }
  } else {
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
