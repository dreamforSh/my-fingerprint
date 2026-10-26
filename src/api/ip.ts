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

export const IpApi = {
  getIp(): Promise<IPData> {
    return fetch('http://ip-api.com/json/').then(res => {
      if (!res.ok) throw new Error(res.statusText);
      return res.json();
    })
  },
  /**
   * 获取为本次请求解析域名的 DNS 服务器，使用随机子域名避免命中缓存
   */
  getDns(): Promise<DnsData> {
    return fetch(`http://${randomLabel()}.edns.ip-api.com/json`, { cache: 'no-store' }).then(res => {
      if (!res.ok) throw new Error(res.statusText);
      return res.json();
    })
  },
}
