const _Date = Date;
const _DateTimeFormat = Intl.DateTimeFormat;

const formatterCache = new Map<string, (d?: Date) => string | undefined>();
const metaCache = new Map<string, { hourBucket: number, offset?: string, dst: boolean }>();

/**
 * 创建时区偏移量格式化器（按时区缓存实例，避免列表渲染时重复构造 ICU 对象）
 * @example
 * const fmt = createLongOffsetFormatter('Asia/Shanghai')
 * fmt() // GMT+08:00
 */
export const createLongOffsetFormatter = (timeZone?: string): undefined | ((d?: Date) => string | undefined) => {
  const key = timeZone ?? '__default__'
  const cached = formatterCache.get(key)
  if (cached) return cached
  try {
    const formatter = new _DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'longOffset',
    });
    const fn = (d?: Date) => {
      const parts = formatter.formatToParts(d ?? new _Date());
      return parts.find(p => p.type === 'timeZoneName')?.value;
    }
    formatterCache.set(key, fn)
    return fn
  } catch (e) { }
}

const getZoneMeta = (timeZone: string) => {
  const hourBucket = Math.floor(_Date.now() / 3600000)
  const hit = metaCache.get(timeZone)
  if (hit && hit.hourBucket === hourBucket) return hit

  const fmt = createLongOffsetFormatter(timeZone)
  if (!fmt) return { hourBucket, offset: undefined, dst: false }

  const now = new _Date()
  const year = now.getUTCFullYear()
  const offset = fmt(now)
  const currentOffset = offset ? longOffsetToMs(offset) : 0

  let minOffset = currentOffset
  for (const m of [0, 3, 6, 9]) {
    const tzName = fmt(new _Date(_Date.UTC(year, m, 1, 12)))
    if (tzName) {
      const ms = longOffsetToMs(tzName)
      if (ms < minOffset) minOffset = ms
    }
  }

  const entry = { hourBucket, offset, dst: currentOffset > minOffset }
  metaCache.set(timeZone, entry)
  return entry
}

/**
 * 获取时区偏移量
 * @returns "GMT+05:30", "GMT-04:00"
 */
export const timeZoneToLongOffset = (timeZone: string, date?: Date): string | undefined => {
  if (!date) return getZoneMeta(timeZone).offset
  return createLongOffsetFormatter(timeZone)?.(date)
}

/**
 * 将 longOffset 转换为 ms
 */
export function longOffsetToMs(offsetStr: string) {
  if (offsetStr.length <= 3) return 0;
  const sign = offsetStr[3] === '+' ? 1 : -1;
  const [hours, minutes = 0, seconds = 0] = offsetStr.slice(4).split(':').map(Number);
  return sign * ((hours * 60 * 60) + (minutes * 60) + seconds) * 1000;
}

/**
 * 将 longOffset 转换为可读格式
 */
export function longOffsetToReadable(offsetStr: string) {
  return offsetStr.length <= 3 ? '+00:00' : offsetStr.slice(3)
}

/**
 * 判断时区是否处于夏令时
 */
export function isCurrentlyDST(timeZone: string): boolean {
  return getZoneMeta(timeZone).dst;
}