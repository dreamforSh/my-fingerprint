import i18n from "@/locales"

/** 请求超时时间（毫秒） */
export const FETCH_TIMEOUT = 10_000

/**
 * 请求出错时的提示文本，超时显示为本地化提示
 */
export const fetchErrorText = (e: any): string => {
  if (e?.name === 'TimeoutError') return i18n.t('tip.action.timeout')
  return e?.message ?? String(e)
}
