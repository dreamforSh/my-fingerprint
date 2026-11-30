import { timeoutSignal } from "@/utils/net"

export type IPData = {
  query: string
  country: string
  countryCode: string
  timezone: string
}

export type DnsData = {
  dns?: { geo: string, ip: string }  // 解析器
  edns?: { geo: string, ip: string }  // 解析器转发的客户端子网
}

const randomLabel = () => Array.from(
  crypto.getRandomValues(new Uint8Array(16)),
  (b) => b.toString(16).padStart(2, '0'),
).join('')

const fetchJson = async (url: string): Promise<any> => {
  /* 超时中止：请求挂起时 sharedAsync 包装的刷新与检测会一直等待同一个 Promise */
  const res = await fetch(url, { cache: 'no-store', signal: timeoutSignal(8000) })
  if (!res.ok) throw new Error(res.statusText || `HTTP ${res.status}`)
  return res.json()
}

export const IpApi = {
  /**
   * 通过 HTTPS 获取出口 IP 的地理位置与时区（主备双源，避免明文 HTTP 中间人劫持与单点限流）
   */
  async getIp(): Promise<IPData> {
    try {
      const d = await fetchJson('https://get.geojs.io/v1/ip/geo.json')
      if (typeof d?.ip === 'string' && d.ip) {
        return {
          query: d.ip,
          country: typeof d.country === 'string' ? d.country : '',
          countryCode: typeof d.country_code === 'string' ? d.country_code.toUpperCase() : '',
          timezone: typeof d.timezone === 'string' ? d.timezone : '',
        }
      }
      throw new Error('Invalid GeoJS response')
    } catch (_) {
      const d = await fetchJson('https://ipwho.is/')
      if (d?.success === false || typeof d?.ip !== 'string' || !d.ip) {
        throw new Error(d?.message || 'IP lookup failed')
      }
      return {
        query: d.ip,
        country: typeof d.country === 'string' ? d.country : '',
        countryCode: typeof d.country_code === 'string' ? d.country_code.toUpperCase() : '',
        timezone: typeof d.timezone?.id === 'string' ? d.timezone.id : '',
      }
    }
  },
  /**
   * 通过 HTTPS 获取为本次请求解析域名的 DNS 服务器，使用随机子域名避免命中缓存
   */
  getDns(): Promise<DnsData> {
    return fetchJson(`https://${randomLabel()}.edns.ip-api.com/json`)
  },
}
