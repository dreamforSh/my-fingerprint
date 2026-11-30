import { useShallow } from "zustand/shallow"
import { useStorageStore } from "../stores/storage"
import { App, Button, InputNumber, Switch, Tooltip, Typography } from "antd"
import {
  CheckCircleOutlined,
  EnvironmentOutlined,
  GlobalOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  WarningFilled,
  WarningOutlined,
} from '@ant-design/icons'
import { ConfigDesc, ConfigItemX } from "../config/item"
import { useTranslation } from "react-i18next"
import TipIcon from "@/components/data/tip-icon"
import { sendToBackground } from "@/utils/message"
import { useState } from "react"
import { useAsyncApi } from "@/utils/hooks"
import { cn } from "@/utils/style"
import { InfoRow, PanelSection } from "../layout/panel-section"
import i18n from "@/locales"
import Loading from "@/components/feedback/loading"

const DNS_RESULT_KEY = 'dns-leak'

/**
 * 上次 DNS 检测结果（仅保存在弹窗本地，关闭弹窗后仍可查看）
 */
const loadDnsResult = (): DnsLeakResult | undefined => {
  try {
    const v = localStorage.getItem(DNS_RESULT_KEY)
    return v ? JSON.parse(v) : undefined
  } catch (_) {
    return undefined
  }
}

const saveDnsResult = (v: DnsLeakResult) => {
  try {
    localStorage.setItem(DNS_RESULT_KEY, JSON.stringify(v))
  } catch (_) { }
}

/**
 * 当天只显示时间，否则显示日期与时间
 */
const formatTime = (ts: number) => {
  const d = new Date(ts)
  const isToday = d.toDateString() === new Date().toDateString()
  return isToday ?
    d.toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' }) :
    d.toLocaleString(i18n.language, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

const CopyableIp = ({ ip }: { ip: string }) => {
  const [t] = useTranslation()
  return <Typography.Text
    className="font-mono text-[13px]"
    copyable={{ tooltips: [t('g.copy'), t('g.copied')] }}
  >{ip}</Typography.Text>
}

/**
 * IP 与所在地区
 */
const Endpoint = ({ ip, geo, leak }: { ip: string, geo?: string, leak?: boolean }) => {
  const [t] = useTranslation()
  return <div className={cn(leak && 'text-danger-600')}>
    <div className="flex items-center justify-end gap-1 font-mono">
      {leak && <Tooltip title={t('label.dns.leak-item')}>
        <WarningFilled className="text-[11px]" aria-label={t('label.dns.leak-item')} />
      </Tooltip>}
      {ip}
    </div>
    <div className={cn('text-[11px] leading-[16px]', leak ? 'text-danger-600' : 'text-[--ant-color-text-tertiary]')}>{geo || '--'}</div>
  </div>
}

const DnsLeakSection = () => {
  const [t] = useTranslation()
  const { message } = App.useApp()
  const [result, setResult] = useState<DnsLeakResult | undefined>(loadDnsResult)

  const {
    api: dnsCheckApi,
    isPending,
  } = useAsyncApi(async () => {
    const res = await sendToBackground({
      type: 'dns.check',
    })
    /* 检测失败时 background 返回 undefined */
    if (!res) throw new Error('DNS check failed')
    setResult(res)
    saveDnsResult(res)
  }, [])

  const checkDns = () => {
    dnsCheckApi().catch((e) => {
      console.warn('DNS check failed:', e)
      message.error(t('label.dns.fail'))
    })
  }

  return <PanelSection
    icon={<SafetyCertificateOutlined />}
    title={t('label.dns.title')}
    help={<TipIcon.Question content={<ConfigDesc desc={t('label.dns.tip', { joinArrays: '\n\n' })} />} />}
    extra={result && <Tooltip title={t('label.dns.recheck')} placement="topRight">
      <Button
        type="text"
        size="small"
        icon={<ReloadOutlined spin={isPending} />}
        disabled={isPending}
        onClick={checkDns}
        aria-label={t('label.dns.recheck')}
      />
    </Tooltip>}
  >
    {result ? <div key={result.createdAt} className={cn('transition-opacity duration-200 animate-fade-in-up', isPending && 'opacity-50')}>
      <div
        role="status"
        className={cn(
          'my-1 px-2 py-1.5 flex items-center gap-2 rounded-md text-[13px] leading-[20px] font-bold',
          result.leak ? 'bg-danger-50 text-danger-700' : 'bg-success-50 text-success-700',
        )}
      >
        {result.leak ? <WarningOutlined /> : <CheckCircleOutlined />}
        <span>{result.leak ? t('label.dns.leak') : t('label.dns.safe')}</span>
        <span className="ml-auto text-[11px] font-normal opacity-80">{formatTime(result.createdAt)}</span>
      </div>
      {result.leak && <p className="m-0 mb-1 text-[12px] leading-[18px] text-[--ant-color-text-secondary]">{t('label.dns.leak-hint')}</p>}
      <InfoRow label={t('label.dns.field.exit')}>
        <Endpoint ip={result.ip} geo={result.country} />
      </InfoRow>
      <InfoRow label={t('label.dns.field.resolver')}>
        <div className="flex flex-col gap-1">
          {result.resolvers.map((v) => <Endpoint key={v.ip} ip={v.ip} geo={v.geo} leak={v.leak} />)}
        </div>
      </InfoRow>
      {result.ecs && <InfoRow label={t('label.dns.field.ecs')}>
        <Endpoint ip={result.ecs.ip} geo={result.ecs.geo} leak={result.ecs.leak} />
      </InfoRow>}
    </div> : <div className="py-1 flex flex-col gap-2">
      <p className="m-0 text-[12px] leading-[18px] text-[--ant-color-text-secondary]">{t('label.dns.desc')}</p>
      <Button type="primary" block loading={isPending} onClick={checkDns}>{t('label.dns.check')}</Button>
    </div>}
  </PanelSection>
}

export const IpModulePanel = ({ }: {}) => {
  const [t] = useTranslation()
  const { message } = App.useApp()
  const [currentInfo, setCurrentInfo] = useState<LocalStorageConfig['input']['ipInfo']>()

  const { config, saveConfigAsync, reloadConfig } = useStorageStore(useShallow((s) => ({
    version: s.version,
    config: s.config,
    saveConfigAsync: s.saveConfigAsync,
    reloadConfig: s.reloadConfig,
  })))
  const action = config?.action.ipInfo;
  const input = currentInfo ?? config?.input.ipInfo;

  const {
    api: reIpInfoApi,
    isPending,
  } = useAsyncApi(async () => {
    const info = await sendToBackground({
      type: 'ip.refresh',
    })
    /* 刷新失败时 background 返回 undefined */
    if (!info) throw new Error('IP refresh failed')
    setCurrentInfo(info)
    await reloadConfig()
  }, [])

  const reIpInfo = () => {
    reIpInfoApi().catch((e) => {
      console.warn('IP refresh failed:', e)
      message.error(t('label.ip.refresh-fail'))
    })
  }

  /* 与后台通信失败（如扩展刚更新、后台重启）时提示，而不是留下未处理的 Promise 拒绝 */
  const withErrorTip = async (fn: () => Promise<void>) => {
    try {
      await fn()
    } catch (e: any) {
      message.error(e?.message ?? String(e))
    }
  }

  const changeEnable = (checked: boolean) => withErrorTip(async () => {
    if (!action) return;
    action.enable = checked;
    if (!checked) setCurrentInfo(undefined)
    await saveConfigAsync();
    await reloadConfig();
  })

  const changeOption = (key: 'enableLanguages' | 'enableTimezone', checked: boolean) => withErrorTip(async () => {
    if (!action || action[key] === checked) return;
    action[key] = checked
    await saveConfigAsync();
    await reloadConfig();
  })

  const changeInterval = (val: number | null) => withErrorTip(async () => {
    if (!action) return;
    const next = Math.max(1, Math.floor(val ?? 5))
    if (action.intervalMin === next) return;
    action.intervalMin = next
    await saveConfigAsync();
  })

  return config && action ? <div key={String(!!config)} className="h-full overflow-y-auto no-scrollbar flex flex-col gap-3 pb-1">

    <PanelSection
      icon={<EnvironmentOutlined />}
      title={t('label.ip.title')}
      extra={<Switch
        size="small"
        checked={action.enable}
        onChange={changeEnable}
        aria-label={t('label.ip.title')}
      />}
    >
      <p className="m-0 py-1 text-[12px] leading-[18px] text-[--ant-color-text-secondary]">{t('label.ip.desc')}</p>
      <ConfigItemX
        label={t('item.title.ip-module.enable-languages')}
        endContent={<TipIcon.Question content={<ConfigDesc desc={t('item.desc.ip-module.enable-languages')} />} />}
      >
        <Switch
          size="small"
          disabled={!action.enable}
          checked={action.enableLanguages}
          onChange={(checked) => changeOption('enableLanguages', checked)}
        />
      </ConfigItemX>
      <ConfigItemX
        label={t('item.title.ip-module.enable-timezone')}
        endContent={<TipIcon.Question content={<ConfigDesc desc={t('item.desc.ip-module.enable-timezone')} />} />}
      >
        <Switch
          size="small"
          disabled={!action.enable}
          checked={action.enableTimezone}
          onChange={(checked) => changeOption('enableTimezone', checked)}
        />
      </ConfigItemX>
      <ConfigItemX
        label={t('item.title.ip-module.interval')}
      >
        <InputNumber
          size="small"
          className="w-20"
          min={1}
          max={1440}
          precision={0}
          disabled={!action.enable}
          value={action.intervalMin ?? 5}
          onChange={changeInterval}
        />
      </ConfigItemX>
    </PanelSection>

    <PanelSection
      icon={<GlobalOutlined />}
      title={t('label.ip.current')}
      extra={action.enable && <Tooltip title={t('label.ip.refresh')} placement="topRight">
        <Button
          type="text"
          size="small"
          icon={<ReloadOutlined spin={isPending} />}
          disabled={isPending}
          onClick={reIpInfo}
          aria-label={t('label.ip.refresh')}
        />
      </Tooltip>}
    >
      {action.enable ? <div key={input?.createdAt ?? 'empty'} className={cn('transition-opacity duration-200 animate-fade-in-up', isPending && !input && 'opacity-50')}>
        <InfoRow label={t('label.ip.field.ip')}>{input?.ip ? <CopyableIp ip={input.ip} /> : '--'}</InfoRow>
        <InfoRow label={t('label.ip.field.countryCode')}>{input?.countryCode ?? '--'}</InfoRow>
        <InfoRow label={t('label.ip.field.timezone')}>{input?.timezone ?? '--'}</InfoRow>
        <InfoRow label={t('label.ip.field.languages')}>{input?.languages?.join(', ') ?? '--'}</InfoRow>
        <InfoRow label={t('label.ip.field.createdAt')}>{input?.createdAt ? formatTime(input.createdAt) : '--'}</InfoRow>
      </div> :
        <p className="m-0 py-1 text-[12px] leading-[18px] text-[--ant-color-text-secondary]">{t('label.ip.disabled-tip')}</p>}
    </PanelSection>

    <DnsLeakSection />

  </div> : <Loading />
}
