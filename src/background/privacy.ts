import { getBrowserInfo } from "@/utils/browser";
import { logManager } from "@/utils/log"

const logger = logManager.createLogger(__LOG_PREFIX_FILE_PATH__);

const settingCallback = (resolve: () => void, reject: (e: Error) => void) => () => {
  if (chrome.runtime.lastError) {
    const message = chrome.runtime.lastError.message
    logger.warn(message)
    reject(new Error(message))
  } else {
    resolve();
  }
}

export const setWebRTCPolicy = async (details?: {}): Promise<void> => {
  const policy = chrome.privacy?.network?.webRTCIPHandlingPolicy;
  if (!policy) {
    const message = "webRTCIPHandlingPolicy not found"
    logger.warn(message)
    throw new Error(message)
  }

  return new Promise((resolve, reject) => {
    const callback = settingCallback(resolve, reject)
    if (details) {
      const { name } = getBrowserInfo()
      if (name === 'firefox') {
        policy.set({ value: "proxy_only" }, callback)
      } else {
        policy.set({ value: "disable_non_proxied_udp" }, callback)
      }
    } else {
      policy.clear({}, callback)
    }
  })
}

/**
 * 关闭网络预测（DNS 预取、预连接），disabled 为 false 时恢复浏览器默认
 */
export const setDnsPrefetchPolicy = async (disabled: boolean): Promise<void> => {
  const setting = chrome.privacy?.network?.networkPredictionEnabled;
  if (!setting) {
    const message = "networkPredictionEnabled not found"
    logger.warn(message)
    throw new Error(message)
  }

  return new Promise((resolve, reject) => {
    const callback = settingCallback(resolve, reject)
    if (disabled) {
      setting.set({ value: false }, callback)
    } else {
      setting.clear({}, callback)
    }
  })
}
