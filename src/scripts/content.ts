/* ----- */
/* 避免import导入，否则build时content会模块化拆分 */
/* ----- */

export {}

const sendToBackground: BackgroundMessage.Sender = (message) => {
  return chrome.runtime.sendMessage(message);
}

const debounce = function <T extends (...args: any) => any>(func: T, wait?: number): (...args: Parameters<T>) => void {
  wait = wait || 300;
  let timeout: number;
  return function (...args: any[]) {
    clearTimeout(timeout)
    timeout = setTimeout(() => func(...args), wait)
  }
}

/* ----- */
/* 脚本内容 */
/* ----- */

const isTopWindow = window === window.top
const fpNoticePool: Record<string, number> = {}
const iframeNoticePool: Record<string, number> = {}

/**
 * 更新badge
 */
const sendBadgeInfo = debounce(() => {
  const keys = Object.keys(fpNoticePool)
  const isHigh = keys.some(v => v.startsWith('strong.'))
  sendToBackground({
    type: 'badge.set',
    text: String(keys.length),
    level: isHigh ? 2 : 1,
  })
})

let boundChannelId: string | undefined
let cspDelivered = false

const deliverCsp = (channelId: string, workerBlob: 'allow' | 'deny') => {
  if (cspDelivered) return;
  cspDelivered = true
  window.dispatchEvent(new CustomEvent(channelId + ':csp', { detail: workerBlob }))
}

const bindNoticeChannel = (id: string) => {
  if (!isTopWindow || boundChannelId === id) return;
  boundChannelId = id
  window.addEventListener(id, (ev) => {
    const detail = (ev as CustomEvent).detail
    if (typeof detail !== 'string') return;
    const i = detail.indexOf('|')
    if (i === -1) return;

    const kind = detail.slice(0, i)
    const pool = kind === 'fp' ? fpNoticePool : kind === 'iframe' ? iframeNoticePool : undefined
    if (!pool) return;

    let data: Record<string, unknown>
    try {
      data = JSON.parse(detail.slice(i + 1))
    } catch (_) {
      return
    }
    if (!data || typeof data !== 'object') return;
    for (const src of Object.keys(data)) {
      const n = data[src]
      if (typeof n === 'number') pool[src] = (pool[src] ?? 0) + n
    }
    if (kind === 'fp') sendBadgeInfo()
  })
}

/**
 * 接收后台在 webNavigation.onCommitted 时主动推送的 CSP，使首屏同步创建的 URL Worker 更早获得许可
 */
chrome.runtime.onMessage.addListener(((msg, _sender, sendResponse) => {
  if (msg?.type === 'csp.push') {
    if (msg.channelId) {
      deliverCsp(msg.channelId, msg.workerBlob)
      bindNoticeChannel(msg.channelId)
    }
    return false;
  }
  if (!isTopWindow) return false;
  switch (msg?.type) {
    case 'notice.get.iframe': {
      sendResponse<'notice.get.iframe'>(iframeNoticePool)
      return false;
    }
    case 'notice.get.fp': {
      sendResponse<'notice.get.fp'>(fpNoticePool)
      return false;
    }
  }
}) as TabMessage.Listener)

/**
 * 单次后台询问同时拿回通道事件名与当前框架 CSP，减少跨进程轮询耗时，并覆盖跨源子框架
 */
sendToBackground({ type: 'csp.get' }).then((csp) => {
  const id = csp?.channelId
  if (id) {
    if (csp.known) {
      deliverCsp(id, csp.restrictive ? 'deny' : 'allow')
    }
    bindNoticeChannel(id)
    return
  }
  if (!isTopWindow) return;
  return chrome.storage.local.get('channel').then(({ channel }) => {
    const fallbackId = (channel as StorageChannel | undefined)?.id
    if (fallbackId) bindNoticeChannel(fallbackId)
  })
}).catch(() => { })
