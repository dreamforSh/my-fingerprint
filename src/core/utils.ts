import { hashNumberFromString, makeSeededRandom, seededRandom } from "@/utils/base";
import type { FingerprintContext } from "./core";
import { isCloudflareCaller } from "./cloudflare";
import { emitNotice } from "./channel";
import {
  NativeWeakMap, NativeWeakSet, apply, construct, floor, fround, getOwnPropertyDescriptor, getPrototypeOf, nativeSetTimeout, nullObject, round,
  typedArrayName, weakMapGet, weakMapSet, weakSetAdd, weakSetHas,
} from "./intrinsics";

//
// --- notification ---
//
let fpNoticePool: Record<string, number> = nullObject()
let iframeNoticePool: Record<string, number> = nullObject()

/**
 * 使用注入时缓存的原生 setTimeout 合并异步通知：
 * 不调用页面可改写的全局 setTimeout / clearTimeout，避免同步属性读取时暴露扩展回调或被假定时器阻塞
 */
const scheduleFlush = (fn: () => void) => {
  let pending = false
  return () => {
    if (pending || !nativeSetTimeout) return
    pending = true
    try {
      apply(nativeSetTimeout, undefined, [() => {
        pending = false
        try {
          fn()
        } catch (_) { }
      }, 300])
    } catch (_) {
      pending = false
    }
  }
}

const sendFpRecord = scheduleFlush(() => {
  emitNotice('fp', fpNoticePool)
  fpNoticePool = nullObject()
})

const sendIframeRecord = scheduleFlush(() => {
  emitNotice('iframe', iframeNoticePool)
  iframeNoticePool = nullObject()
})

/**
 * 记录指纹数量
 */
export const notify = (key: string) => {
  if (typeof window === 'undefined') return;
  fpNoticePool[key] = (fpNoticePool[key] ?? 0) + 1
  sendFpRecord()
}

/**
 * 记录iframe数量
 */
export const notifyIframeOrigin = (key?: string) => {
  if (!key || key === 'null') key = 'about:blank';
  iframeNoticePool[key] = (iframeNoticePool[key] ?? 0) + 1
  sendIframeRecord()
}

// 
// --- random ---
// 

/**
 * 随机canvas噪音
 */
/*
 * 噪音由种子算出：取整等只用手写实现，页面改写 Math、Array.prototype.push 既拿不到噪音值，也无法清空噪音
 */

export const randomCanvasNoise = (seed: number): number => {
  const rand = makeSeededRandom(seed, 4294967296, 0)
  return floor(rand()) | 0
}

/**
 * 获取[x, y, ...]，区间[-1, 1]
 */
export const randomWebglNoise = (seed: number): number[] => {
  const rand = makeSeededRandom(seed, 1, -1)
  const ps: number[] = []
  for (let i = 0; i < 20; i++) {
    ps[i] = rand()
  }
  return ps;
}

/**
 * 获取随机字体噪音
 */
export const randomFontNoise = (seed: number, mark: string): number => {
  const random = seededRandom((seed + hashNumberFromString(mark)) % Number.MAX_SAFE_INTEGER, 3, 0)
  if ((random * 10) % 1 < 0.9) return 0;
  return floor(random) - 1;
}

/**
 * 获取随机屏幕尺寸
 */
export const randomScreenSize = (screen: Screen, seed: number) => {
  /* 只放大：屏幕比真实的小时，最大化的窗口（outerWidth 等）会比屏幕还大 */
  const offset = round(seededRandom(seed, 100, 1))
  const ratio = screen.width / screen.height;

  let width: number
  let height: number
  if (screen.width >= screen.height) {
    // 偏移宽度
    width = screen.width + offset;
    height = round(width / ratio);
  } else {
    // 偏移高度
    height = screen.height + offset;
    width = round(height * ratio);
  }

  return { width, height };
}


// 
// --- other ---
// 

//
// --- 参数转换 ---
//

/*
 * 钩子按参数值决定是否处理时，需先与原生一致地转换参数并写回：
 * 否则页面传入带 toString / valueOf 的对象，判断会被跳过而原生方法照常转换，防护失效
 */

/** DOMString：模板字符串按 ToString 转换（Symbol 抛出 TypeError，与原生一致） */
export const toDOMString = (v: unknown): string => `${v as any}`

/** unsigned long / GLenum */
export const toUint32 = (v: unknown): number => (+(v as any)) >>> 0

//
// --- dom ---
//

/*
 * 查找与进入 iframe 用到的 DOM 方法在注入时缓存：页面若改写 contentWindow、querySelectorAll、
 * nodeName 等，新建的 iframe 就不会被注入，页面可以从中读取真实值
 */
const protoOf = (name: string): any => (globalThis as any)[name]?.prototype
const getterOf = (proto: any, key: string): Function | undefined => proto ? getOwnPropertyDescriptor(proto, key)?.get : undefined
const setterOf = (proto: any, key: string): Function | undefined => proto ? getOwnPropertyDescriptor(proto, key)?.set : undefined

const QSA_ELEMENT: Function | undefined = protoOf('Element')?.querySelectorAll
const QSA_DOCUMENT: Function | undefined = protoOf('Document')?.querySelectorAll
const QSA_FRAGMENT: Function | undefined = protoOf('DocumentFragment')?.querySelectorAll
const QUERY_SELECTOR_ALL: Function[] = []
for (const fn of [QSA_ELEMENT, QSA_DOCUMENT, QSA_FRAGMENT]) {
  if (fn) QUERY_SELECTOR_ALL[QUERY_SELECTOR_ALL.length] = fn
}

const CONTENT_WINDOW: Function[] = []
const CONTENT_DOCUMENT: Function[] = []
for (const name of ['HTMLIFrameElement', 'HTMLFrameElement', 'HTMLObjectElement']) {
  const p = protoOf(name)
  const cw = getterOf(p, 'contentWindow')
  if (cw) CONTENT_WINDOW[CONTENT_WINDOW.length] = cw
  const cd = getterOf(p, 'contentDocument')
  if (cd) CONTENT_DOCUMENT[CONTENT_DOCUMENT.length] = cd
}

const GET_SVG_DOCUMENT: Function[] = []
for (const name of ['HTMLIFrameElement', 'HTMLObjectElement', 'HTMLEmbedElement']) {
  const fn = protoOf(name)?.getSVGDocument
  if (fn) GET_SVG_DOCUMENT[GET_SVG_DOCUMENT.length] = fn
}

const getDefaultView = getterOf(protoOf('Document'), 'defaultView')
const docCreateElement: Function | undefined = protoOf('Document')?.createElement
const NativeOffscreenCanvas: any = typeof OffscreenCanvas === 'undefined' ? undefined : OffscreenCanvas
const dateNow = Date.now
const getNodeListLength = getterOf(protoOf('NodeList'), 'length')
const nodeListItem: Function | undefined = protoOf('NodeList')?.item
const getAddedNodes = getterOf(protoOf('MutationRecord'), 'addedNodes')
const getNodeName = getterOf(protoOf('Node'), 'nodeName')
const getParentNode = getterOf(protoOf('Node'), 'parentNode')
const getShadowRoot = getterOf(protoOf('Element'), 'shadowRoot')
const closedShadowRoots: WeakMap<object, ShadowRoot> = new NativeWeakMap()
let hasDynamicShadowRoot = false

export const registerShadowRoot = (host: unknown, root: unknown) => {
  if (host != null && typeof host === 'object' && root != null && typeof root === 'object') {
    hasDynamicShadowRoot = true
    weakMapSet(closedShadowRoots, host, root as ShadowRoot)
  }
}

const shadowRootOf = (el: any): any => {
  if (el == null || typeof el !== 'object') return
  const closed = weakMapGet(closedShadowRoots, el)
  if (closed) return closed
  if (getShadowRoot) {
    try {
      return apply(getShadowRoot, el, [])
    } catch (_) { }
  }
}

const EMPTY: any[] = []

const getTypedArrayLength = getterOf(typeof Uint8Array === 'undefined' ? undefined : getPrototypeOf(Uint8Array.prototype), 'length')!

/**
 * TypedArray.length（原生 getter）
 */
export const typedArrayLength = (arr: ArrayLike<number>): number => apply(getTypedArrayLength, arr, [])

const RECT_ACCESSORS: Record<string, PropertyDescriptor | undefined> = nullObject()
for (const key of ['x', 'y', 'width', 'height']) {
  RECT_ACCESSORS[key] = protoOf('DOMRect') && getOwnPropertyDescriptor(protoOf('DOMRect'), key)
}
const getRectListLength = getterOf(protoOf('DOMRectList'), 'length')

/**
 * 读取 DOMRect 属性（原生 getter）
 */
export const rectGet = (rect: DOMRect, key: 'x' | 'y' | 'width' | 'height'): number => apply(RECT_ACCESSORS[key]!.get!, rect, [])

/**
 * 写入 DOMRect 属性（原生 setter）
 */
export const rectSet = (rect: DOMRect, key: 'x' | 'y' | 'width' | 'height', v: number) => apply(RECT_ACCESSORS[key]!.set!, rect, [v])

/**
 * DOMRectList.length（原生 getter）
 */
export const rectListLength = (list: DOMRectList): number => apply(getRectListLength!, list, [])

/**
 * 布局单位（CSS 像素）：Chromium 1/64，Firefox 1/60
 * 尺寸噪音取其整数倍：测量值仍落在布局网格上，与原生一样是单精度浮点数
 */
export const layoutUnitOf = (browser?: string) => browser === 'firefox' ? 1 / 60 : 1 / 64

/**
 * 移动 k 个布局单位：原值在网格上时结果也在网格上（经变换的元素不在网格上，只保持单精度）
 */
export const shiftLayout = (v: number, k: number, unit: number): number => {
  const n = round(v / unit)
  return fround(fround(n * unit) === v ? (n + k) * unit : v + k * unit)
}

const XHTML_NS = 'http://www.w3.org/1999/xhtml'
const getNamespaceURI = getterOf(protoOf('Element'), 'namespaceURI')

/**
 * DOM 尺寸加噪的适用范围：只有一个矩形（单行）的行内 HTML 元素与 Range
 * - 块级、替换元素的宽高可由 getComputedStyle 读出，与矩形对比就能发现噪音（行内元素为 auto）
 * - 多行时各行矩形与外接矩形难以同时保持一致
 * - SVG 等元素另有 getBBox 等不经过这里的测量方法
 * 用到的方法在钩取窗口时（页面脚本运行前）取得
 */
export const makeRectScope = (win: Window & typeof globalThis) => {
  const computedStyle = win.getComputedStyle
  const propertyValue = win.CSSStyleDeclaration?.prototype.getPropertyValue
  const elementRects = win.Element.prototype.getClientRects
  const rangeRects = win.Range?.prototype.getClientRects

  const rectCount = (rects: Function | undefined, target: object): number => {
    try {
      return rects ? rectListLength(apply(rects, target, [])) : 0
    } catch (_) {
      return 0
    }
  }

  /*
   * 计算样式的判断结果短时缓存（同一元素 16ms 内复用）：getComputedStyle 会触发样式计算，
   * 布局代码在循环中反复读取 getBoundingClientRect / offsetWidth 时开销很大
   */
  const styleCache: WeakMap<object, { t: number, ok: boolean }> = new NativeWeakMap()
  const isAutoSized = (el: Element): boolean => {
    const now = dateNow()
    const hit = weakMapGet(styleCache, el)
    if (hit && now - hit.t < 16 && now >= hit.t) return hit.ok
    let ok = false
    try {
      if (apply(getNamespaceURI!, el, []) === XHTML_NS) {
        const style = apply(computedStyle, win, [el])
        ok = apply(propertyValue!, style, ['width']) === 'auto' && apply(propertyValue!, style, ['height']) === 'auto'
      }
    } catch (_) {
      ok = false
    }
    const entry = nullObject<{ t: number, ok: boolean }>()
    entry.t = now
    entry.ok = ok
    weakMapSet(styleCache, el, entry)
    return ok
  }

  return {
    /**
     * 行内、单行（只有一个矩形）的 HTML 元素：尺寸由文本决定，加噪不会与 CSS 指定的宽高矛盾
     * @param count 已取得的矩形数量（getClientRects 中），未知时读取
     */
    element: (el: Element, count?: number): boolean => {
      if (!getNamespaceURI || !computedStyle || !propertyValue) return false
      if (!isAutoSized(el)) return false
      return (count ?? rectCount(elementRects, el)) === 1
    },
    range: (range: Range, count?: number): boolean => (count ?? rectCount(rangeRects, range)) === 1,
  }
}

const NODE_GETTERS = {
  nodeType: getterOf(protoOf('Node'), 'nodeType'),
  firstChild: getterOf(protoOf('Node'), 'firstChild'),
  lastChild: getterOf(protoOf('Node'), 'lastChild'),
  childNodes: getterOf(protoOf('Node'), 'childNodes'),
  isConnected: getterOf(protoOf('Node'), 'isConnected'),
}
const CHAR_DATA_GETTERS = {
  length: getterOf(protoOf('CharacterData'), 'length'),
  data: getterOf(protoOf('CharacterData'), 'data'),
}
const charDataSubstringData: Function | undefined = protoOf('CharacterData')?.substringData
/**
 * 沿原型链查找 getter：接口层级随浏览器版本变化（如新版 Chromium 在 AbstractRange 与 Range 之间
 * 加了 NodeRange，startContainer / endContainer 定义在它上面）
 */
const getterInChain = (proto: any, key: string): Function | undefined => {
  for (let p = proto, depth = 0; p != null && depth < 8; p = getPrototypeOf(p), depth++) {
    const getter = getterOf(p, key)
    if (getter) return getter
  }
}
const RANGE_GETTERS = {
  startContainer: getterInChain(protoOf('Range'), 'startContainer'),
  endContainer: getterInChain(protoOf('Range'), 'endContainer'),
  startOffset: getterInChain(protoOf('Range'), 'startOffset'),
  endOffset: getterInChain(protoOf('Range'), 'endOffset'),
}

/** Node 属性（原生 getter） */
export const nodeGet = (node: any, key: keyof typeof NODE_GETTERS): any => apply(NODE_GETTERS[key]!, node, [])

/** CharacterData 属性（原生 getter） */
export const charDataGet = (node: any, key: keyof typeof CHAR_DATA_GETTERS): any => apply(CHAR_DATA_GETTERS[key]!, node, [])

/** CharacterData.substringData（原生方法） */
export const charDataSubstring = (node: any, offset: number, count: number): string => (
  apply(charDataSubstringData!, node, [offset, count])
)

/** Range 属性（原生 getter） */
export const rangeGet = (range: any, key: keyof typeof RANGE_GETTERS): any => apply(RANGE_GETTERS[key]!, range, [])

/** NodeList.item（原生方法） */
export const nodeListAt = (list: any, i: number): any => apply(nodeListItem!, list, [i])

/**
 * NodeList 转为数组（原生 length / item）
 */
const nodeListToArray = (list: any): any[] => {
  if (!list || !getNodeListLength || !nodeListItem) return EMPTY
  const res: any[] = []
  const len = apply(getNodeListLength, list, [])
  for (let i = 0; i < len; i++) {
    res[i] = apply(nodeListItem, list, [i])
  }
  return res
}

/** 安全读取 Node.nodeType（非 Node 对象返回 0，不向外部抛出异常） */
/**
 * 节点是否已连接到文档（原生 getter）
 * 未连接的框架没有窗口，无需扫描：离线构建的 DOM 树最终挂到文档上时会被再次扫描
 * 无法判断时视为已连接，宁可多扫描也不漏注入
 */
export const isConnectedNode = (node: any): boolean => {
  if (!NODE_GETTERS.isConnected || node == null || typeof node !== 'object') return true
  try {
    return apply(NODE_GETTERS.isConnected, node, []) !== false
  } catch (_) {
    return true
  }
}

export const nodeTypeOf = (node: any): number => {
  if (!NODE_GETTERS.nodeType || node == null || typeof node !== 'object') return 0
  try {
    return apply(NODE_GETTERS.nodeType, node, [])
  } catch (_) {
    return 0
  }
}

/**
 * 按选择器查找节点（按 nodeType 直接分派原生 querySelectorAll，避免对文本节点反复试错抛异常）
 */
export const queryAll = (root: any, selector: string): any[] => {
  const nt = nodeTypeOf(root)
  const fn = nt === 1 ? QSA_ELEMENT : nt === 9 ? QSA_DOCUMENT : nt === 11 ? QSA_FRAGMENT : undefined
  if (fn) {
    try {
      return nodeListToArray(apply(fn, root, [selector]))
    } catch (_) {
      return EMPTY
    }
  }
  if (nt !== 0) return EMPTY
  for (let i = 0; i < QUERY_SELECTOR_ALL.length; i++) {
    try {
      return nodeListToArray(apply(QUERY_SELECTOR_ALL[i], root, [selector]))
    } catch (_) { }
  }
  return EMPTY
}

const FRAME_SELECTOR = 'iframe,frame,object,embed'

/**
 * 脚本元素的 src 属性（原生方法读取），不是脚本元素时返回 null
 */
export const scriptSrcOf = (node: any): string | null => {
  if (nodeNameOf(node) !== 'SCRIPT') return null
  try {
    return attrOf(node, 'src')
  } catch (_) {
    return null
  }
}

export const isFrameNode = (node: any): boolean => {
  const name = nodeNameOf(node)
  return name === 'IFRAME' || name === 'FRAME' || name === 'OBJECT' || name === 'EMBED'
}

/**
 * 查找节点自身、子树及（开/闭）ShadowRoot 内的所有框架元素（iframe / frame / object / embed）
 * @param checkDeclarativeShadow 是否扫描声明式 ShadowRoot（HTML 解析路径开启；纯节点插入仅在页面创建过 ShadowRoot 时扫描 '*'）
 */
export const findIframes = (root: any, checkDeclarativeShadow = false): any[] => {
  const rootType = nodeTypeOf(root)
  if (rootType !== 1 && rootType !== 9 && rootType !== 11) return EMPTY
  const scanShadowTree = checkDeclarativeShadow || hasDynamicShadowRoot
  const res: any[] = []
  const collect = (target: any, nt: number, depth: number) => {
    if (!target || depth > 8) return
    if (nt === 1 && isFrameNode(target)) res[res.length] = target
    const direct = queryAll(target, FRAME_SELECTOR)
    for (let i = 0; i < direct.length; i++) {
      res[res.length] = direct[i]
    }
    if (nt === 1) {
      const ownSr = shadowRootOf(target)
      if (ownSr) collect(ownSr, 11, depth + 1)
    }
    if (scanShadowTree) {
      const allEls = queryAll(target, '*')
      for (let i = 0; i < allEls.length; i++) {
        const sr = shadowRootOf(allEls[i])
        if (sr) collect(sr, 11, depth + 1)
      }
    }
  }
  collect(root, rootType, 0)
  return res
}

const getAttributeFn: Function | undefined = protoOf('Element')?.getAttribute

/**
 * Element.getAttribute（原生方法）
 */
export const attrOf = (el: any, name: string): string | null => apply(getAttributeFn!, el, [name])

/**
 * Node.parentNode（原生 getter）
 */
export const parentNodeOf = (node: any): any => {
  if (!getParentNode || node == null || typeof node !== 'object') return
  try {
    return apply(getParentNode, node, [])
  } catch (_) { }
}

/**
 * Document.defaultView（原生 getter）
 */
export const defaultViewOf = (doc: any): any => {
  if (!getDefaultView || doc == null || typeof doc !== 'object') return
  try {
    return apply(getDefaultView, doc, [])
  } catch (_) { }
}

/**
 * MutationRecord.addedNodes
 */
export const addedNodesOf = (record: any): any[] => {
  if (!getAddedNodes) return EMPTY
  try {
    return nodeListToArray(apply(getAddedNodes, record, []))
  } catch (_) {
    return EMPTY
  }
}

/**
 * Node.nodeName
 */
export const nodeNameOf = (node: any): string | undefined => {
  if (!getNodeName || node == null || typeof node !== 'object') return
  try {
    return apply(getNodeName, node, [])
  } catch (_) { }
}

/**
 * 框架元素的宿主窗口（兼容 iframe / frame / object / embed）
 */
export const contentWindowOf = (node: any): any => {
  if (node == null || typeof node !== 'object') return
  for (let i = 0; i < CONTENT_WINDOW.length; i++) {
    try {
      const cw = apply(CONTENT_WINDOW[i], node, [])
      if (cw) return cw
    } catch (_) { }
  }
  for (let i = 0; i < CONTENT_DOCUMENT.length; i++) {
    try {
      const doc = apply(CONTENT_DOCUMENT[i], node, [])
      const cw = doc && defaultViewOf(doc)
      if (cw) return cw
    } catch (_) { }
  }
  for (let i = 0; i < GET_SVG_DOCUMENT.length; i++) {
    try {
      const doc = apply(GET_SVG_DOCUMENT[i], node, [])
      const cw = doc && defaultViewOf(doc)
      if (cw) return cw
    } catch (_) { }
  }
}

//
// --- canvas ---
//

/*
 * 加噪流程用到的画布方法在注入时缓存：页面若改写 getContext、putImageData、width 等，
 * 噪音就写不进画布，toDataURL 会直接返回真实图像。原生方法可跨 realm 调用（只校验对象类型）。
 */
type CanvasNatives = {
  getContext: Function
  width?: Function
  height?: Function
  setWidth?: Function
  setHeight?: Function
  getImageData: Function
  putImageData: Function
  getContextAttributes?: Function
  ctxCanvas?: Function
}

const canvasNativesOf = (canvas: any, ctx2d: any): CanvasNatives | undefined => {
  const cp = canvas?.prototype
  const xp = ctx2d?.prototype
  if (!cp || !xp) return;
  return {
    getContext: cp.getContext,
    width: getterOf(cp, 'width'),
    height: getterOf(cp, 'height'),
    setWidth: setterOf(cp, 'width'),
    setHeight: setterOf(cp, 'height'),
    getImageData: xp.getImageData,
    putImageData: xp.putImageData,
    getContextAttributes: xp.getContextAttributes,
    ctxCanvas: getterOf(xp, 'canvas'),
  }
}

const CANVAS_NATIVES = [
  canvasNativesOf(typeof HTMLCanvasElement === 'undefined' ? undefined : HTMLCanvasElement,
    typeof CanvasRenderingContext2D === 'undefined' ? undefined : CanvasRenderingContext2D),
  canvasNativesOf(typeof OffscreenCanvas === 'undefined' ? undefined : OffscreenCanvas,
    typeof OffscreenCanvasRenderingContext2D === 'undefined' ? undefined : OffscreenCanvasRenderingContext2D),
]

const imageDataProto = typeof ImageData === 'undefined' ? undefined : ImageData.prototype
const getImageDataData = getterOf(imageDataProto, 'data')!
const getImageDataWidth = getterOf(imageDataProto, 'width')!
const getImageDataHeight = getterOf(imageDataProto, 'height')!

/**
 * 按对象类型选取原生方法：用无副作用的 getter 判断类型，类型不符时原生 getter 抛出 TypeError
 */
export const pickCanvasNatives = (self: any, key: 'width' | 'ctxCanvas'): CanvasNatives | undefined => {
  for (let i = 0; i < CANVAS_NATIVES.length; i++) {
    const n = CANVAS_NATIVES[i]
    const brand = n?.[key]
    if (!n || !brand) continue;
    try {
      apply(brand, self, [])
      return n
    } catch (_) { }
  }
}

/**
 * 页面已取得过渲染上下文的画布
 * 加噪时不能为尚无上下文的画布创建 2d 上下文：画布会被占用，页面之后取 webgl 上下文得到 null，
 * 取 2d 上下文得到的也是以默认属性创建的那个
 */
const contextCanvases: WeakSet<object> = new NativeWeakSet()

export const markCanvasContext = (canvas: unknown) => {
  if (canvas !== null && typeof canvas === 'object') weakSetAdd(contextCanvases, canvas)
}

/**
 * 读取画布尺寸并获取 2d 上下文（原生方法）
 * 画布尚无上下文（空白）或是其他类型的上下文时返回 undefined
 */
export const getCanvas2d = (canvas: any): { width: number, height: number, ctx: any, natives: CanvasNatives } | undefined => {
  if (!weakSetHas(contextCanvases, canvas)) return;
  const n = pickCanvasNatives(canvas, 'width')
  if (!n) return;
  const width = apply(n.width!, canvas, [])
  const height = apply(n.height!, canvas, [])
  if (!(width > 0 && height > 0)) return;
  /* 已有上下文时不会新建：已有 2d 上下文则返回它，其他类型返回 null */
  const ctx = apply(n.getContext, canvas, ['2d'])
  return ctx ? { width, height, ctx, natives: n } : undefined
}

const imul = Math.imul
const NativeUint32Array = Uint32Array
const NativeUint16Array = Uint16Array
const typedArrayProto = getPrototypeOf(Uint8Array.prototype)
const getTypedBuffer = getterOf(typedArrayProto, 'buffer')!
const getTypedByteOffset = getterOf(typedArrayProto, 'byteOffset')!

const mix32 = (h: number, v: number) => {
  h = imul(h ^ v, 0x9E3779B1)
  return h ^ (h >>> 15)
}

/** 读取区域外一圈的像素（与区域同格式），用于判断区域边缘像素的邻居；为空表示透明黑 */
export type NoiseBorder = {
  top?: ArrayLike<number>
  bottom?: ArrayLike<number>
  left?: ArrayLike<number>
  right?: ArrayLike<number>
}

/**
 * 以 32 位字访问像素：8 位格式每像素 1 个字，rgba-float16 每像素 2 个字；不支持的格式返回 undefined
 */
const pixelWords = (data: any, pixels: number) => {
  const kind = typedArrayName(data)
  const wpp = kind === 'Uint8ClampedArray' || kind === 'Uint8Array' ? 1 : kind === 'Float16Array' ? 2 : 0
  if (!wpp) return;
  const words: Uint32Array = construct(NativeUint32Array, [apply(getTypedBuffer, data, []), apply(getTypedByteOffset, data, []), pixels * wpp])
  return { wpp, words }
}

/**
 * 对像素缓冲区施加微幅扰动（只修改读出的副本，不修改原画布）
 *
 * 是否加噪只由种子、像素自身及其上下左右邻居的颜色决定，与像素在读取区域中的位置无关：
 * 分条读取、偏移读取、drawImage 平移后读取得到的噪音都与整图读取一致，无法拼接或比对出真实像素
 * - 全透明像素、与任一邻居颜色相同的像素（纯色区域）保持不变，纯色填充的检测读不出噪音
 * - 8 位格式：不透明像素只对 RGB 单通道 ±1（alpha 保持 255）；半透明像素对 alpha 在 [1, 254] 内 ±1
 * - rgba-float16 格式：按半精度位表示 ±1（最小可表示变化），不透明像素的 alpha 保持 1.0
 * 先按原始数据收集需要加噪的像素再统一修改，判断不受已修改像素影响
 * @param border 读取区域外一圈的像素；为空时视为透明黑（读取区域即整张画布时与原生越界读取一致）
 */
export const applyNoiseToPixels = (pixelData: any, sw: number, sh: number, key: number, border?: NoiseBorder): boolean => {
  if (!(sw > 0 && sh > 0)) return false
  const pw = pixelWords(pixelData, sw * sh)
  if (!pw) return false
  const { wpp, words } = pw
  const bTop = border?.top && pixelWords(border.top, sw)?.words
  const bBottom = border?.bottom && pixelWords(border.bottom, sw)?.words
  const bLeft = border?.left && pixelWords(border.left, sh)?.words
  const bRight = border?.right && pixelWords(border.right, sh)?.words

  /* 邻居的第 w 个字：区域外从 border 读取 */
  const neighbor = (x: number, y: number, w: number): number => {
    if (y < 0) return bTop ? bTop[x * wpp + w] : 0
    if (y >= sh) return bBottom ? bBottom[x * wpp + w] : 0
    if (x < 0) return bLeft ? bLeft[y * wpp + w] : 0
    if (x >= sw) return bRight ? bRight[y * wpp + w] : 0
    return words[(y * sw + x) * wpp + w]
  }

  const u16 = wpp === 2 ? construct(NativeUint16Array, [apply(getTypedBuffer, pixelData, []), apply(getTypedByteOffset, pixelData, []), sw * sh * 4]) as Uint16Array : undefined

  /* 收集命中的像素（无原型对象作列表，不经过页面可改写的 Array.prototype） */
  const hits: Record<number, number> = nullObject()
  let count = 0

  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const p = y * sw + x
      const base = p * wpp
      const alphaZero = u16 ? (u16[p * 4 + 3] & 0x7fff) === 0 : pixelData[p * 4 + 3] === 0
      if (alphaZero) continue

      /* 先只用像素自身粗筛 1/4，减少大画布的邻居比较开销 */
      let h = key
      for (let w = 0; w < wpp; w++) h = mix32(h, words[base + w])
      if ((h & 3) !== 0) continue

      let edge = true
      for (let n = 0; n < 4 && edge; n++) {
        const nx = n === 0 ? x : n === 1 ? x : n === 2 ? x - 1 : x + 1
        const ny = n === 0 ? y - 1 : n === 1 ? y + 1 : y
        let same = true
        for (let w = 0; w < wpp; w++) {
          const v = neighbor(nx, ny, w)
          if (v !== words[base + w]) same = false
          h = mix32(h, v)
        }
        if (same) edge = false
      }
      if (!edge || ((h >>> 2) & 3) !== 0) continue

      hits[count++] = p
      hits[count++] = h
    }
  }

  for (let i = 0; i < count; i += 2) {
    const p = hits[i]
    const h = hits[i + 1]
    const delta = (h >>> 4) & 1 ? 1 : -1
    const ch = ((h >>> 5) & 0xffff) % 3
    if (u16) {
      const ai = p * 4 + 3
      const opaque = u16[ai] === 0x3c00
      const idx = opaque ? p * 4 + ch : ai
      const v = u16[idx]
      /* 只在有限正数范围内调整，不越过 0 / 1.0（alpha）或无穷大 */
      const max = opaque ? 0x7bff : 0x3bff
      u16[idx] = v <= 0 ? 1 : v >= max ? v - 1 : v + delta
    } else {
      const index = p * 4
      const alpha = pixelData[index + 3]
      if (alpha === 255) {
        const v = pixelData[index + ch]
        pixelData[index + ch] = v === 255 ? 254 : v === 0 ? 1 : v + delta
      } else {
        pixelData[index + 3] = alpha === 254 ? 253 : alpha === 1 ? 2 : alpha + delta
      }
    }
  }

  return count > 0
}

/**
 * 读取并加噪 2d 画布像素（不回写原画布：保证多次 getImageData 结果完全幂等且不破坏页面可见渲染）
 * @param args getImageData 的参数（原样传给原生方法，参数校验与报错与原生一致）
 */
export const drawNoiseTo2d = (
  _: FingerprintContext,
  key: number,
  target: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  args: any[],
) => {
  /* 类型不符时交给原生方法抛出与原生一致的错误 */
  const n = pickCanvasNatives(target, 'ctxCanvas') ?? (CANVAS_NATIVES[0] ?? CANVAS_NATIVES[1])!

  /*
   * 坐标参数先转换为数值再交给原生方法：之后还要用它们读取区域外一圈的像素，
   * 不重复转换就不会再次调用页面对象的 valueOf（参数不足时不转换，由原生先报参数个数错误）
   */
  if (args.length >= 4) {
    for (let i = 0; i < 4; i++) {
      if (typeof args[i] !== 'number') args[i] = +args[i]
    }
  }
  const imageData = apply(n.getImageData, target, args)
  const sw: number = apply(getImageDataWidth, imageData, [])
  const sh: number = apply(getImageDataHeight, imageData, [])
  if (sw <= 0 || sh <= 0 || isCloudflareCaller()) return imageData;

  /* 原生调用成功，参数均为合法数值；宽高为负时区域原点在另一侧 */
  const rw = args[2] | 0
  const rh = args[3] | 0
  const x0 = (args[0] | 0) + (rw < 0 ? rw : 0)
  const y0 = (args[1] | 0) + (rh < 0 ? rh : 0)

  let border: NoiseBorder | undefined
  try {
    const canvas = n.ctxCanvas ? apply(n.ctxCanvas, target, []) : undefined
    const cn = canvas && pickCanvasNatives(canvas, 'width')
    const cw: number = cn ? apply(cn.width!, canvas, []) : 0
    const ch: number = cn ? apply(cn.height!, canvas, []) : 0
    /* 读取区域覆盖整张画布时，区域外都是透明黑，无需再读 */
    if (!(x0 <= 0 && y0 <= 0 && x0 + sw >= cw && y0 + sh >= ch)) {
      const read = (x: number, y: number, w: number, h: number) => {
        const opts = args.length > 4 ? [x, y, w, h, args[4]] : [x, y, w, h]
        return apply(getImageDataData, apply(n.getImageData, target, opts), [])
      }
      border = nullObject()
      border.top = read(x0, y0 - 1, sw, 1)
      border.bottom = read(x0, y0 + sh, sw, 1)
      border.left = read(x0 - 1, y0, 1, sh)
      border.right = read(x0 + sw, y0, 1, sh)
    }
  } catch (_) {
    border = undefined
  }

  const pixelData = apply(getImageDataData, imageData, [])
  applyNoiseToPixels(pixelData, sw, sh, key, border)
  return imageData
}

/**
 * 生成带噪音的离屏画布副本供 toDataURL / toBlob / convertToBlob / createImageBitmap 导出：
 * - 不修改页面原画布
 * - 跨域污染（tainted）画布读取失败时返回 undefined，交由原方法抛出与原生完全一致的 SecurityError
 */
export const cloneNoisedCanvas = (
  noise: number,
  canvas: any,
  needHtmlCanvas: boolean,
  doc?: Document,
): any => {
  const c2d = getCanvas2d(canvas)
  if (!c2d) return undefined

  let imageData: ImageData
  try {
    imageData = apply(c2d.natives.getImageData, c2d.ctx, [0, 0, c2d.width, c2d.height])
  } catch (_) {
    return undefined
  }

  const pixelData = apply(getImageDataData, imageData, [])
  if (!applyNoiseToPixels(pixelData, c2d.width, c2d.height, noise)) return undefined

  let colorSpace: string | undefined
  if (c2d.natives.getContextAttributes) {
    try {
      colorSpace = apply(c2d.natives.getContextAttributes, c2d.ctx, [])?.colorSpace
    } catch (_) { }
  }
  const ctxOpts: any = colorSpace ? nullObject() : undefined
  if (ctxOpts) ctxOpts.colorSpace = colorSpace

  if (needHtmlCanvas) {
    const htmlNatives = CANVAS_NATIVES[0]
    if (!doc || !docCreateElement || !htmlNatives?.setWidth || !htmlNatives?.setHeight) return undefined
    try {
      const clone = apply(docCreateElement, doc, ['canvas'])
      apply(htmlNatives.setWidth, clone, [c2d.width])
      apply(htmlNatives.setHeight, clone, [c2d.height])
      const cloneCtx = apply(htmlNatives.getContext, clone, ctxOpts ? ['2d', ctxOpts] : ['2d'])
      if (!cloneCtx) return undefined
      apply(htmlNatives.putImageData, cloneCtx, [imageData, 0, 0])
      return clone
    } catch (_) {
      return undefined
    }
  }

  const offNatives = CANVAS_NATIVES[1]
  if (NativeOffscreenCanvas && offNatives) {
    try {
      const clone = construct(NativeOffscreenCanvas, [c2d.width, c2d.height])
      const cloneCtx = apply(offNatives.getContext, clone, ctxOpts ? ['2d', ctxOpts] : ['2d'])
      if (!cloneCtx) return undefined
      apply(offNatives.putImageData, cloneCtx, [imageData, 0, 0])
      return clone
    } catch (_) { }
  }

  return undefined
}

type Canvas2d = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

const TEXT_METRICS_KEYS: (keyof TextMetrics)[] = [
  'width',
  'actualBoundingBoxLeft',
  'actualBoundingBoxRight',
  'actualBoundingBoxAscent',
  'actualBoundingBoxDescent',
]

/**
 * 为 measureText 返回的 TextMetrics 添加噪音
 * @param pick 返回噪音标识（相同标识的噪音保持一致），为空则不处理
 * @param noise 根据噪音标识与属性名计算噪音
 */
export const hookTextMetrics = (
  { gthis, win, useProxy, useGetterProxy }: FingerprintContext,
  notifyKey: string,
  pick: (text: string, target: Canvas2d) => string | undefined,
  noise: (mark: string, key: string) => number,
) => {
  const proto = gthis.TextMetrics?.prototype
  if (!proto) return;

  const marks: WeakMap<TextMetrics, string> = new NativeWeakMap()

  const intfs = [win?.CanvasRenderingContext2D, gthis.OffscreenCanvasRenderingContext2D]
  for (let i = 0; i < intfs.length; i++) {
    const intf = intfs[i]
    if (!intf) continue;
    useProxy(intf.prototype, 'measureText', {
      apply(target, thisArg: Canvas2d, args: any) {
        if (args.length > 0 && pickCanvasNatives(thisArg, 'ctxCanvas')) {
          args[0] = toDOMString(args[0])
        }
        const metrics: TextMetrics = apply(target, thisArg, args)
        const text = args[0]
        if (metrics && typeof text === 'string') {
          const mark = pick(text, thisArg)
          if (mark != null && !isCloudflareCaller()) {
            notify(notifyKey)
            weakMapSet(marks, metrics, mark)
          }
        }
        return metrics
      }
    })
  }

  useGetterProxy(proto, TEXT_METRICS_KEYS, (key, getter) => ({
    apply(target, thisArg: TextMetrics, args: any) {
      const value = apply(getter, thisArg, [])
      const mark = weakMapGet(marks, thisArg)
      if (mark == null || typeof value !== 'number' || value === 0 || isCloudflareCaller()) return value;
      /* 结果保持为 float32 可表示的值：引擎内部以 float 计算文本宽度，加噪后不应出现 Math.fround(v) !== v */
      return fround(value + noise(mark, key))
    }
  }))
}
