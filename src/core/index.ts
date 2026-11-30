import { FingerprintContext, isCfSkipped } from "./core";
import { genRandomSeed, existParentDomain } from "@/utils/base";
import { getBrowser } from "@/utils/equipment";
import { logManager } from '@/utils/log';
import {
  channelWinKey, derivePageSeed, initChannel, onChannelMessage, onContentEvent, postToWindow, relayNotice, sign,
  splitPayload,
} from "./channel";
import {
  apply, defineProperty, fnToString, getOwnPropertyNames, getPrototypeOf, isArray, nullObject, reflectSetPrototypeOf, strSlice,
  stringify,
} from "./intrinsics";

const logger = logManager.createLogger(__LOG_PREFIX_FILE_PATH__);

/**
 * 顶层窗口的源（ancestorOrigins 的最后一项），不可用或为不透明源时返回 undefined
 */
const topOriginOf = (ancestors?: DOMStringList): string | undefined => {
  if (!ancestors || !ancestors.length) return;
  const origin = ancestors[ancestors.length - 1]
  return origin && origin !== 'null' ? origin : undefined
}

/**
 * 源中的主机名（注入时调用，页面脚本尚未运行）
 */
const hostOfOrigin = (origin: string): string | undefined => {
  try {
    return new URL(origin).hostname || undefined
  } catch (_) { }
}

/**
 * 判断站点策略是否允许注入（true 表示需要注入防护，false 表示跳过）
 */
const shouldInjectHost = (ps: LocalStoragePolicies, topHost: string, frameHost?: string): boolean => {
  if (ps.isBlacklistMode) {
    if (!existParentDomain(ps.blacklist, topHost)) return false;
    if (frameHost && frameHost !== topHost && !existParentDomain(ps.blacklist, frameHost)) return false;
    return true;
  } else {
    if (existParentDomain(ps.whitelist, topHost)) return false;
    if (frameHost && frameHost !== topHost && existParentDomain(ps.whitelist, frameHost)) return false;
    return true;
  }
}

/**
 * 生成注入 Worker 专用的脱敏配置：
 * 移除全局/浏览器原始种子、UI 语言、出口 IP 缓存、订阅地址与本机字体屏蔽列表（blocklist），
 * 防止页面或 Worker 脚本反向提取用户真实环境信息
 */
const sanitizeWorkerConfig = (conf: LocalStorageConfig) => {
  const safeAction: Record<string, any> = nullObject()
  safeAction.fonts = {
    enable: conf.action.fonts.enable,
    allowlist: conf.action.fonts.allowlist,
    blocklist: [],
  }
  safeAction.cloudflare = conf.action.cloudflare

  const safeConf: Record<string, any> = nullObject()
  safeConf.enable = conf.enable
  safeConf.seed = nullObject()
  safeConf.fp = conf.fp
  safeConf.action = safeAction
  return safeConf
}

const OBJECT_PROTO = Object.prototype

/**
 * 把注入参数中的普通对象改为无原型
 * 读取不存在的属性会沿原型链落到页面可改写的 Object.prototype：页面在上面定义 getter（兼容模式下页面脚本可能先于注入运行，
 * 快速注入模式下钩子之后的延迟读取同样如此），getter 的 this 就是注入参数或配置对象，种子与通信密钥随之泄露
 * 数组保留原型（需要数组方法），只处理其中的元素
 */
const detachProto = (v: any, depth: number) => {
  if (v == null || typeof v !== 'object' || depth > 32) return
  if (isArray(v)) {
    for (let i = 0; i < v.length; i++) detachProto(v[i], depth + 1)
    return
  }
  if (getPrototypeOf(v) !== OBJECT_PROTO) return
  reflectSetPrototypeOf(v, null)
  const keys = getOwnPropertyNames(v)
  for (let i = 0; i < keys.length; i++) detachProto(v[keys[i]], depth + 1)
}

// @ts-ignore
const args = _args;
try {
  detachProto(args, 0)
} catch (_) { }

// ------------
// script entry
// ------------
(() => {
  const storage: LocalStorage | undefined = args.storage;

  const logLevel = (storage?.config?.prefs?.logLevel ?? args.options?.logLevel ?? "NONE") as LogLevelString;
  logManager.setLevel(logLevel);

  logger.debug("coreInject args", args);

  if (typeof window !== "undefined") {
    // @ts-ignore
    if (!args.fun && typeof coreInject === 'function') args.fun = coreInject;
    if (!window || !storage || !storage.config?.enable) return;

    /**
     * Cloudflare 验证兼容：验证组件（Turnstile / Challenge）会检测环境是否被篡改。
     * 验证上下文包括 `challenges.cloudflare.com` 的 iframe（及其子框架）；站点域名下的人机验证页
     * 只有开启 sitePages 时才识别（其信号可由站点伪造，默认不信任），
     * 在其中完全不介入（不设置全局标记、不注入钩子、不监听消息），把验证交还给浏览器与真人，
     * 同时不影响承载页面本身的指纹防护。请求头的跳过见 background/request.ts。
     */
    if (isCfSkipped(storage.config, window)) {
      logger.debug('skip cloudflare challenge context:', location.href);
      return;
    }

    /* 顶层窗口命中白名单（或黑名单模式下未命中）时，整个标签页完全不介入，不在 window 上留下任何 symbol 或监听器 */
    if (window.top === window && !shouldInjectHost(storage.policies, location.hostname)) {
      return;
    }

    /* 页面脚本运行前完成：注入 Worker 所需的源码与脱敏配置、通信标识 */
    if (typeof args.fun === 'function') {
      args.funSrc = fnToString(args.fun);
      args.funName = args.fun.name;
    }
    args.confJson = stringify(sanitizeWorkerConfig(storage.config));
    args.logLevel = logLevel;

    initChannel(storage.channel, `${storage.config.seed.browser}:${storage.config.seed.global}`);
    const winKey = channelWinKey()!;

    const hook = (win: Window & typeof globalThis, data: WindowStorage | undefined) => {
      if (!data) return;
      if (!shouldInjectHost(storage.policies, data.host, win.location.hostname)) return;

      try {
        const ctx = FingerprintContext.hookWindow(win, {
          info: data,
          conf: storage.config,
          args,
          myProxy: data.myProxy,
          symbol: data.symbol,
        });
        if (ctx && !data.myProxy) {
          data.myProxy = ctx.myProxy
          data.symbol = ctx.symbol
        }
      } catch (_) { }
    }

    const browser = getBrowser(navigator.userAgent);
    const initialWorkerBlob: 'allow' | 'deny' | undefined = (
      args.workerBlob === 'allow' || args.workerBlob === 'deny' ? args.workerBlob : undefined
    )

    if (window.top === window) {
      /* 页面标识可公开，页面种子由密钥与标识派生 */
      const loadId = '' + genRandomSeed();
      const data: WindowStorage = {
        host: location.hostname,
        loadId,
        seed: derivePageSeed(loadId),
        hooked: false,
        browser,
        workerBlob: initialWorkerBlob,
      }
      try {
        defineProperty(window, winKey, {
          value: data,
          writable: true,
          configurable: true,
          enumerable: false,
        });
      } catch (_) {
        // @ts-ignore
        window[winKey] = data;
      }

      /* 页面 CSP 是否允许把 URL Worker 换成 blob Worker（后台读取响应头，经内容脚本转交） */
      onContentEvent(':csp', (detail) => {
        if (detail === 'allow' || detail === 'deny') data.workerBlob = detail
      })

      onChannelMessage(window, (payload, source, origin) => {
        const parts = splitPayload(payload, 3);
        const type = parts[0], kind = parts[1], json = parts[2];
        if (type === 'get' && source) {
          /* 回复跨源 iframe：只含页面已知的信息与签名 */
          const body = data.host + '|' + loadId;
          postToWindow(source, 'run|' + body + '|' + sign('run|' + body), origin === 'null' ? '*' : origin);
        } else if (type === 'notice' && kind && json) {
          relayNotice(kind, json);
        }
      })
      hook(window, data)
      return;
    }

    try {
      /* 同源子框架：共享顶层窗口的种子与代理注册表 */
      const top: any = window.top ?? window
      const data = top[winKey] as WindowStorage | undefined
      hook(window, data)
    } catch (_) {
      /* 跨源子框架：接收内容脚本转交的当前子框架 CSP */
      let subWorkerBlob: 'allow' | 'deny' | undefined = undefined
      let subData: WindowStorage | undefined = undefined
      onContentEvent(':csp', (detail) => {
        if (detail === 'allow' || detail === 'deny') {
          subWorkerBlob = detail
          if (subData) subData.workerBlob = detail
        }
      })

      /*
       * 能经 location.ancestorOrigins 同步得知顶层源时（Chrome）立即注入，iframe 自己的脚本运行前即受保护；
       * 页面种子无法同步取得，改由密钥与顶层源派生（同一会话、同一顶层站点内稳定）
       */
      const topOrigin = topOriginOf(location.ancestorOrigins)
      const topHost = topOrigin && hostOfOrigin(topOrigin)
      if (topHost) {
        if (!shouldInjectHost(storage.policies, topHost, location.hostname)) return;
        const loadId = 'origin:' + topOrigin
        subData = {
          host: topHost,
          loadId,
          seed: derivePageSeed(loadId),
          hooked: false,
          browser,
          workerBlob: subWorkerBlob,
        }
        hook(window, subData)
        return;
      }

      /* 否则（Firefox）向顶层取得页面信息后注入 */
      let done = false
      onChannelMessage(window, (payload) => {
        if (done) return;
        const parts = splitPayload(payload, 4);
        const type = parts[0], host = parts[1], loadId = parts[2], tag = parts[3];
        if (type !== 'run' || !loadId || tag !== sign('run|' + host + '|' + loadId)) return;
        done = true
        subData = {
          host,
          loadId,
          seed: derivePageSeed(loadId),
          hooked: false,
          browser,
          workerBlob: subWorkerBlob,
        }
        hook(window, subData)
      })
      postToWindow(window.top ?? window, 'get')
    }
  }
  else if (typeof self !== "undefined") {
    const options = args.options;
    if (options) {
      /*
       * 专用 Worker 启动时立即吊销自身包装用的临时 blob URL（此时脚本已被引擎加载完毕），
       * 使页面与 Worker 内部都无法通过 fetch 读取注入源码与种子；随后 WorkerLocation 会被还原为原地址
       */
      if (options.selfRevoke && typeof self.URL?.revokeObjectURL === 'function') {
        try {
          const revoke = self.URL.revokeObjectURL
          const href = self.location?.href
          if (typeof href === 'string' && strSlice(href, 0, 5) === 'blob:') {
            apply(revoke, self.URL, [href])
          }
          if (typeof options.revokeUrl === 'string') {
            apply(revoke, self.URL, [options.revokeUrl])
          }
        } catch (_) { }
      }
      /* 将源码传递下去，支持 Worker 内嵌套创建的子 Worker 继续注入 */
      // @ts-ignore
      if (typeof coreInject === 'function') {
        options.args = {
          // @ts-ignore
          funSrc: fnToString(coreInject),
          // @ts-ignore
          funName: coreInject.name,
          confJson: stringify(options.conf),
          logLevel: options.logLevel,
        }
      }
      FingerprintContext.hookWorker(self, options)
    }
  }
})()
