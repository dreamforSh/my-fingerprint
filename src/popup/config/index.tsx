import { Badge, Collapse, type CollapseProps } from "antd"
import { memo } from "react"
import { useChangeCount } from "@/utils/hooks/change"
import { useTranslation } from "react-i18next"
import WeakFpConfigGroup, { WEAK_FP_ITEMS } from "./group/weak"
import StrongFpConfigGroup, { STRONG_FP_ITEMS } from "./group/strong"
import PrefsConfigGroup from "./group/prefs"
import ScriptConfigGroup from "./group/script"
import { useShallow } from "zustand/shallow"
import { useStorageStore } from "../stores/storage"
import { FontConfigGroup } from "./font-group"
import { HookType } from "@/types/enum"
import { cn } from "@/utils/style"
import ProfileToolbar from "./profile-toolbar"

type FpItems = Pair<keyof HookFingerprint, HookFingerprintKey>[]

const countActive = (fp: HookFingerprint | undefined, items: FpItems) => {
  if (!fp) return 0;
  return items.filter(([group, key]) => {
    const mode: HookMode | undefined = (fp[group] as any)?.[key]
    return mode != null && typeof mode.type === 'number' && mode.type !== HookType.default
  }).length
}

/**
 * 已开启数量
 */
const CountPill = memo(({ count, total }: { count: number, total?: number }) => {
  const [t] = useTranslation()
  const text = total == null ? (count ? t('g.enabled') : t('g.disabled')) : `${count}/${total}`
  /* 数量变化时弹跳一下，提示开关已生效；首次渲染不播放 */
  const changes = useChangeCount(count)
  return <span
    key={changes}
    className={cn(
      "inline-block px-2 rounded-full text-[12px] leading-[20px] tabular-nums transition-colors duration-200",
      changes > 0 && "animate-pop",
      count ?
        "bg-success-50 text-success-700" :
        "bg-[--ant-color-fill-tertiary] text-[--ant-color-text-secondary]",
    )}
    title={total == null ? undefined : t('label.config.active', { count, total })}
  >{text}</span>
})

export const FConfig = () => {
  const [t] = useTranslation()

  /* 配置被原地修改后 version 递增，这里只订阅由配置派生的计数，计数不变时不重渲染 */
  const { strongCount, weakCount, isFontEnabled, isShowScriptBadge } = useStorageStore(useShallow((s) => ({
    strongCount: countActive(s.config?.fp, STRONG_FP_ITEMS),
    weakCount: countActive(s.config?.fp, WEAK_FP_ITEMS),
    isFontEnabled: !!s.config?.action?.fonts?.enable,
    isShowScriptBadge: !s.config?.action?.fastInject,
  })))

  const items: CollapseProps['items'] = [
    {
      key: 'strong',
      label: t('label.config.strong'),
      extra: <CountPill count={strongCount} total={STRONG_FP_ITEMS.length} />,
      children: <StrongFpConfigGroup />,
    },
    {
      key: 'weak',
      label: t('label.config.weak'),
      extra: <CountPill count={weakCount} total={WEAK_FP_ITEMS.length} />,
      children: <WeakFpConfigGroup />,
    },
    {
      key: 'font',
      label: t('label.config.font'),
      extra: <CountPill count={isFontEnabled ? 1 : 0} />,
      children: <FontConfigGroup />,
    },
    {
      key: 'script',
      label: <Badge dot={isShowScriptBadge} offset={[4, 0]}>{t('label.config.script')}</Badge>,
      children: <ScriptConfigGroup />,
    },
    {
      key: 'prefs',
      label: t('label.config.prefs'),
      children: <PrefsConfigGroup />,
    },
  ].map((item) => ({
    ...item,
    className: cn(
      'mb-2 last:mb-0 !border-0 bg-[--ant-color-bg-container] !rounded-lg overflow-hidden',
      '[&>.ant-collapse-header]:!items-center [&>.ant-collapse-header]:!py-2.5 [&>.ant-collapse-header]:font-bold',
      '[&>.ant-collapse-header]:transition-colors [&>.ant-collapse-header]:duration-200 [&>.ant-collapse-header:hover]:bg-[--ant-color-fill-quaternary]',
      '[&_.ant-collapse-expand-icon_.anticon]:transition-transform [&_.ant-collapse-expand-icon_.anticon]:duration-300 [&_.ant-collapse-expand-icon_.anticon]:ease-out-expo',
      '[&_.ant-collapse-content-box]:!px-3 [&_.ant-collapse-content-box]:!pt-0',
    ),
  }))

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <ProfileToolbar />
      <div className="grow overflow-auto no-scrollbar">
        <Collapse
          size="small"
          className="bg-[--ant-layout-body-bg]"
          bordered={false}
          accordion
          expandIconPosition="end"
          items={items}
        />
      </div>
    </div>
  )
}

export default FConfig
