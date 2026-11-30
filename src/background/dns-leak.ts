import { IpApi, type DnsData } from "@/api/ip";
import { sharedAsync } from "@/utils/timer";
import { logManager } from "@/utils/log";

const logger = logManager.createLogger(__LOG_PREFIX_FILE_PATH__);

/** 探测次数，多次探测以发现同时使用的多个解析器 */
const PROBE_COUNT = 3

/**
 * 取出 geo 中的国家，格式为 `国家 - 运营商`
 */
const geoCountry = (geo?: string) => {
  if (!geo) return '';
  const i = geo.indexOf(' - ')
  return (i < 0 ? geo : geo.slice(0, i)).trim()
}

const COUNTRY_SYNONYMS: Record<string, string> = {
  'republic of korea': 'south korea',
  'korea, republic of': 'south korea',
  'russian federation': 'russia',
  'czech republic': 'czechia',
  'viet nam': 'vietnam',
  'turkiye': 'turkey',
  'türkiye': 'turkey',
  'united states of america': 'united states',
  'usa': 'united states',
  'uk': 'united kingdom',
  'great britain': 'united kingdom',
  'hong kong sar china': 'hong kong',
  'hong kong sar': 'hong kong',
  'macao sar china': 'macau',
  'macao': 'macau',
  'taiwan, province of china': 'taiwan',
}

/**
 * 归一化不同 GeoIP 数据库的英文国名差异（如 "The Netherlands" vs "Netherlands"）
 */
export const normalizeCountryName = (name?: string): string => {
  if (!name) return ''
  let s = name.trim().toLowerCase().replace(/^the\s+/, '')
  if (COUNTRY_SYNONYMS[s]) s = COUNTRY_SYNONYMS[s]
  return s
}

const regionNameOf = (countryCode?: string): string => {
  if (!countryCode || countryCode.length !== 2) return ''
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(countryCode.toUpperCase()) ?? ''
  } catch (_) {
    return ''
  }
}

export const isCountryMismatch = (country: string, countryCode?: string, geo?: string) => {
  const other = normalizeCountryName(geoCountry(geo))
  if (!other) return false
  const expectedA = normalizeCountryName(country)
  const expectedB = normalizeCountryName(regionNameOf(countryCode))
  if (!expectedA && !expectedB) return false
  return other !== expectedA && (!expectedB || other !== expectedB)
}

/**
 * DNS 泄漏检测：对比出口 IP 与 DNS 解析器（及其透露的客户端子网）所在国家
 */
export const checkDnsLeak = sharedAsync(async (): Promise<DnsLeakResult> => {
  const probesTask = Promise.all(Array.from({ length: PROBE_COUNT }, () =>
    IpApi.getDns().catch((e) => {
      logger.warn('dns probe failed:', e)
      return undefined
    })
  ))
  const ipData = await IpApi.getIp()
  const probes = (await probesTask).filter((v): v is DnsData => !!v?.dns?.ip)

  if (!probes.length) {
    throw new Error('dns probe failed')
  }

  const country = ipData.country ?? ''
  const countryCode = ipData.countryCode
  const resolvers = new Map<string, DnsLeakResult['resolvers'][number]>()
  let ecs: DnsLeakResult['ecs']

  for (const { dns, edns } of probes) {
    if (dns && !resolvers.has(dns.ip)) {
      resolvers.set(dns.ip, { ip: dns.ip, geo: dns.geo, leak: isCountryMismatch(country, countryCode, dns.geo) })
    }
    if (edns?.ip && !ecs) {
      ecs = { ip: edns.ip, geo: edns.geo, leak: isCountryMismatch(country, countryCode, edns.geo) }
    }
  }

  const list = [...resolvers.values()]
  const res: DnsLeakResult = {
    ip: ipData.query,
    country,
    resolvers: list,
    ecs,
    leak: list.some((v) => v.leak) || !!ecs?.leak,
    createdAt: Date.now(),
  }

  logger.info('checkDnsLeak:', res)

  return res
})
