type SizeInfo = {
  width: number
  height: number
}

type TimeZoneInfo = {
  zone: string
  locales: string[]
}

type EquipmentInfo = {
  platform: string
  appVersion: string
  userAgent: string
}

type FullVersion = {
  major: string
  full: string
}

type Brand = {
  brand: string
  version: string
}

type NavigatorUADataAttr = {
  brands: Brand[]
  platform: string
  mobile: boolean
}

type NavigatorUAData = NavigatorUADataAttr & {
  getHighEntropyValues?: (opt?: string[]) => Promise<HighEntropyValuesAttr>
}

type HighEntropyValuesAttr = NavigatorUADataAttr & {
  fullVersionList?: Brand[]
  uaFullVersion?: string
}

type SeededFn<T = any> = (seed: number) => T

type GpuInfo = {
  vendor?: string
  renderer?: string
}

type ScreenSize = {
  width?: number
  height?: number
}

type ScreenDepth = {
  colorDepth?: number
  pixelDepth?: number
  /** @deprecated 旧字段 */
  color?: number
  /** @deprecated 旧字段 */
  pixel?: number
}

type ClientHintsInfo = {
  ua: {
    userAgent: string
    appVersion: string
    platform: string
  }
  uaData: {
    arch: string
    bitness: string
    mobile: boolean
    model: string
    platform: string
    platformVersion: string
    formFactors: string[]
    wow64?: boolean
    uaFullVersion: string
    versions: {
      brand: string
      version: string
    }[]
  }
}

type I18nString = string | Record<string, string>

/**
 * DNS 泄漏检测结果
 */
type DnsLeakResult = {
  ip: string  // 出口 IP
  country: string  // 出口 IP 所在国家
  resolvers: {
    ip: string
    geo: string  // `国家 - 运营商`
    leak: boolean  // 所在国家与出口 IP 不一致
  }[]
  ecs?: {  // 解析器向上游透露的客户端子网（EDNS Client Subnet）
    ip: string
    geo: string
    leak: boolean
  }
  leak: boolean
  createdAt: number
}

/** 使用文件路径作为日志前缀时，需要在编译期间进行处理。
 * 
 * 这是一个占位符，后期需要配合插件，将其替换成真实的文件路径
 */
declare const __LOG_PREFIX_FILE_PATH__: string;