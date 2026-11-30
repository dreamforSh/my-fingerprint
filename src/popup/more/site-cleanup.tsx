import { tryUrl } from "@/utils/base"
import { sendToBackground } from "@/utils/message"
import { App, Button, Popconfirm } from "antd"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { requestPermission } from "@/utils/browser"
import { getCurrentTab } from "@/utils/tabs"

type SiteCleanupScope = Extract<BackgroundMessage.ParamByType<'site.cleanup'>['scope'], string>

export const SiteCleanupView = () => {
  const [t] = useTranslation()
  const { message } = App.useApp()
  const [url, setUrl] = useState<URL>()
  const [isPending, setIsPending] = useState(false)
  const [isInvalid, setIsInvalid] = useState(false)

  useEffect(() => {
    getCurrentTab().then((tab) => {
      const u = tryUrl(tab?.url as any)
      if (u?.protocol === 'http:' || u?.protocol === 'https:') {
        setUrl(u)
      } else {
        setIsInvalid(true)
      }
    }).catch(() => setIsInvalid(true))
  }, [])

  const handleCleanup = async (scope: SiteCleanupScope) => {
    if (!url) return;

    /*
     * 必须在点击处理中第一时间同步调用 permissions.request（Firefox 要求在用户手势内调用，先 await 检查会被拒绝）
     * 已授权时直接返回 true，不会弹窗
     */
    const granted = await requestPermission('browsingData')
    if (!granted) {
      message.error(t('tip.permission.denied'))
      return;
    }

    const failText = t(`tip.site-cleanup.scope-${scope}-fail`)
    setIsPending(true)
    try {
      const result = await sendToBackground({
        type: 'site.cleanup',
        scope,
        urls: [url.origin],
      })

      if (result?.ok) {
        message.success(t(`tip.site-cleanup.scope-${scope}-ok`))
      } else if (result?.messageKey) {
        message.error(`${failText}: ${t(result.messageKey)}`)
      } else {
        message.error(`${failText}: ${result?.message}`)
      }
    } catch (e: any) {
      message.error(`${failText}: ${e?.message ?? e}`)
    } finally {
      setIsPending(false)
    }
  }

  return <div className="relative">
    {isInvalid && <div className="absolute inset-0 bg-[--ant-color-bg-container]/75 backdrop-blur-sm flex items-center justify-center z-10">
      <span className="text-[--ant-color-text-secondary] font-semibold">{t('tip.site-cleanup.current-unavailable')}</span>
    </div>}

    <div className="p-3 flex justify-center items-center gap-2 *:grow">
      <Button
        loading={isPending}
        disabled={isInvalid}
        onClick={() => handleCleanup('cache')}>
        {t('label.site-cleanup-cache')}
      </Button>

      <Popconfirm
        title={t('tip.site-cleanup.scope-all-prompt')}
        okText={t('g.confirm')}
        cancelText={t('g.cancel')}
        okType='danger'
        onConfirm={() => handleCleanup('all')}>
        <Button
          danger
          loading={isPending}
          disabled={isInvalid}>
          {t('label.site-cleanup-all')}
        </Button>
      </Popconfirm>
    </div>
  </div>
}

export default SiteCleanupView
