/**
 * 配置的校验、合并与差异计算
 * 纯函数模块（不引用 @/ 别名与 chrome API），后台与弹窗共用，便于单元测试
 */

/** HookType 的全部取值（与 types/enum.ts 保持一致；这里不引用 enum，避免测试环境无法剥离 TS 枚举） */
const HOOK_TYPES: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7]

/** 可能污染原型的键 */
const FORBIDDEN_KEYS: readonly string[] = ['__proto__', 'constructor', 'prototype']

const hasOwn = (obj: object, key: PropertyKey) => Object.prototype.hasOwnProperty.call(obj, key)

export const isPlainObject = (v: unknown): v is Record<string, any> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * 指纹项（带 type 字段的对象）：合并时整体替换，不做深合并
 */
export const isHookMode = (v: unknown): v is { type: number, value?: unknown, tag?: string } =>
  isPlainObject(v) && hasOwn(v, 'type')

/**
 * 深拷贝 JSON 值，去掉原型污染键与无法序列化的值
 */
export const cloneJson = <T>(v: T): T => {
  if (Array.isArray(v)) return v.map((item) => cloneJson(item)) as T
  if (isPlainObject(v)) {
    const out: Record<string, any> = {}
    for (const k of Object.keys(v)) {
      if (FORBIDDEN_KEYS.includes(k)) continue
      const val = v[k]
      if (val === undefined || typeof val === 'function' || typeof val === 'symbol' || typeof val === 'bigint') continue
      out[k] = cloneJson(val)
    }
    return out as T
  }
  return v
}

/**
 * JSON 值深比较
 */
export const jsonEqual = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      if (!jsonEqual(a[i], b[i])) return false
    }
    return true
  }
  if (isPlainObject(a)) {
    if (!isPlainObject(b)) return false
    const ka = Object.keys(a).filter((k) => a[k] !== undefined)
    const kb = Object.keys(b).filter((k) => b[k] !== undefined)
    if (ka.length !== kb.length) return false
    for (const k of ka) {
      if (!hasOwn(b, k) || !jsonEqual(a[k], b[k])) return false
    }
    return true
  }
  return false
}

/**
 * 按模板（默认配置）的结构过滤外部传入的配置补丁（导入、订阅、弹窗消息、自定义预设）：
 * - 丢弃模板中不存在的键与原型污染键
 * - 丢弃与模板类型不符的值（如把对象写成 null、把数字写成字符串），避免后续读取时抛错导致弹窗白屏或钩子失效
 * - 指纹项（模板带 type）需为合法的 HookType，只保留 type / value / tag
 * - 非指纹项的数组只保留字符串元素
 * @returns 过滤后的补丁；整体无效时返回 undefined
 */
export const sanitizeConfigPatch = (patch: unknown, template: unknown): unknown => {
  if (isHookMode(template)) {
    if (!isPlainObject(patch) || !HOOK_TYPES.includes(patch.type as number)) return undefined
    const out: Record<string, any> = { type: patch.type }
    if (hasOwn(patch, 'value') && patch.value !== undefined && patch.value !== null) {
      out.value = cloneJson(patch.value)
    }
    if (typeof patch.tag === 'string') out.tag = patch.tag
    return out
  }
  if (Array.isArray(template)) {
    if (!Array.isArray(patch)) return undefined
    return patch.filter((v) => typeof v === 'string')
  }
  if (isPlainObject(template)) {
    if (!isPlainObject(patch)) return undefined
    const out: Record<string, any> = {}
    for (const k of Object.keys(patch)) {
      if (FORBIDDEN_KEYS.includes(k) || !hasOwn(template, k)) continue
      const v = sanitizeConfigPatch(patch[k], template[k])
      if (v !== undefined) out[k] = v
    }
    return out
  }
  if (template === undefined || template === null) return undefined
  if (typeof patch !== typeof template) return undefined
  if (typeof patch === 'number' && !Number.isFinite(patch)) return undefined
  return patch
}

/**
 * 把补丁合并到目标（返回新对象，不修改目标）
 * 指纹项整体替换；数组整体替换；跳过原型污染键
 * 补丁中显式为 undefined 的键表示删除（仅后台内部调用可用，经消息传递的 JSON 不含 undefined）
 */
export const deepMergeConfig = <T>(target: T, source: unknown): T => {
  if (source === undefined) return target
  if (!isPlainObject(target) || !isPlainObject(source) || isHookMode(source)) {
    return cloneJson(source) as T
  }
  const result: Record<string, any> = { ...target }
  for (const key of Object.keys(source)) {
    if (FORBIDDEN_KEYS.includes(key)) continue
    const srcVal = source[key]
    if (srcVal === undefined) {
      delete result[key]
      continue
    }
    const tgtVal = result[key]
    if (isPlainObject(srcVal) && !isHookMode(srcVal) && isPlainObject(tgtVal) && !isHookMode(tgtVal)) {
      result[key] = deepMergeConfig(tgtVal, srcVal)
    } else {
      result[key] = cloneJson(srcVal)
    }
  }
  return result as T
}

/**
 * 计算 next 相对 prev 的补丁（只含发生变化的字段）
 * 指纹项与数组发生变化时整体给出；next 中缺失的键不产生补丁（不表达删除）
 * @returns 无变化时返回 undefined
 */
export const diffConfig = (prev: unknown, next: unknown): unknown => {
  if (next === undefined) return undefined
  if (!isPlainObject(prev) || !isPlainObject(next) || isHookMode(prev) || isHookMode(next)) {
    return jsonEqual(prev, next) ? undefined : cloneJson(next)
  }
  const out: Record<string, any> = {}
  let changed = false
  for (const k of Object.keys(next)) {
    if (FORBIDDEN_KEYS.includes(k)) continue
    const d = diffConfig(prev[k], next[k])
    if (d !== undefined) {
      out[k] = d
      changed = true
    }
  }
  return changed ? out : undefined
}

type ProfileLike = {
  id: string
  name: string
  createdAt: number
  updatedAt?: number
  config: any
}

/**
 * 校验自定义预设列表：丢弃无效项与重复 id，预设配置按模板过滤后补全为完整配置
 * 预设中不保留出口 IP 缓存（input.ipInfo 不在模板中），导出分享时不会泄露真实 IP
 */
export const sanitizeProfiles = (list: unknown, template: unknown): ProfileLike[] => {
  if (!Array.isArray(list)) return []
  const out: ProfileLike[] = []
  const seen = new Set<string>()
  for (const p of list) {
    if (!isPlainObject(p) || typeof p.id !== 'string' || !p.id || seen.has(p.id)) continue
    const config = sanitizeConfigPatch(p.config, template)
    if (!config) continue
    seen.add(p.id)
    const profile: ProfileLike = {
      id: p.id,
      name: typeof p.name === 'string' && p.name ? p.name : p.id,
      createdAt: typeof p.createdAt === 'number' && Number.isFinite(p.createdAt) ? p.createdAt : Date.now(),
      config: deepMergeConfig(cloneJson(template), config),
    }
    if (typeof p.updatedAt === 'number' && Number.isFinite(p.updatedAt)) profile.updatedAt = p.updatedAt
    out.push(profile)
  }
  return out
}

/**
 * 按 id 合并预设：同 id 以传入的为准，其余保留，不会因导入或订阅清空本地预设
 */
export const mergeProfiles = <P extends { id: string }>(current: readonly P[] | undefined, incoming: readonly P[]): P[] => {
  const res = [...(current ?? [])]
  for (const p of incoming) {
    const i = res.findIndex((v) => v.id === p.id)
    if (i === -1) res.push(p)
    else res[i] = p
  }
  return res
}

/**
 * 订阅地址只允许 HTTPS，或扩展包内的相对路径（如 config.json）
 * 明文 HTTP 可被中间人篡改，而订阅会在每次浏览器启动时自动应用
 * @returns 可拉取的地址；不允许时返回 undefined
 */
export const resolveSubscribeUrl = (raw: string, toExtensionUrl: (path: string) => string): string | undefined => {
  const url = raw.trim()
  if (!url) return undefined
  if (!url.includes('://')) {
    if (url.startsWith('//')) return undefined
    return toExtensionUrl(url.replace(/^\/+/, ''))
  }
  try {
    const u = new URL(url)
    return u.protocol === 'https:' ? u.href : undefined
  } catch (_) {
    return undefined
  }
}
