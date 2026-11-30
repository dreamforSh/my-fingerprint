import { useStorageStore } from "@/popup/stores/storage"
import { memo } from "react"
import { useTranslation } from "react-i18next"
import TipIcon from "@/components/data/tip-icon"
import { genRandomSeed, hashNumberFromString } from "@/utils/base"
import { App, Badge, Button, Input, Spin, Switch, Tooltip } from "antd"
import { LoadingOutlined, RedoOutlined } from '@ant-design/icons'
import { requestPermission } from "@/utils/browser"
import { ConfigDesc, ConfigItemX, ConfigItemY } from "../item"
import { sendToBackground } from "@/utils/message"
import { useShallow } from "zustand/shallow"
import { Md } from "@/components/data/markdown"

const nsImportTag = ['unsupport-import']

export const ScriptConfigGroup = memo(() => {
  const [t] = useTranslation()

  const { message } = App.useApp()

  /* 配置被原地修改，订阅本组实际显示的字段（随 version 递增重新计算），其余配置项的修改不会触发重渲染 */
  const {
    config, saveConfig,
    globalSeedText, fastInject, cloudflareEnable, cloudflareSitePages,
  } = useStorageStore(useShallow((s) => ({
    config: s.config,
    saveConfig: s.saveConfig,
    globalSeedText: s.config ? (s.config.input?.globalSeed ?? String(s.config.seed?.global ?? '')) : '',
    fastInject: !!s.config?.action?.fastInject,
    cloudflareEnable: s.config?.action?.cloudflare?.enable ?? true,
    cloudflareSitePages: s.config?.action?.cloudflare?.sitePages ?? false,
  })))

  const isShowBadge = !fastInject;

  /**
   * set global seed
   */
  const onSetGlobalSeed = (value: string) => {
    if (!config) return;

    if (value === '') {
      config.seed.global = 0
      config.input.globalSeed = ''
      saveConfig()
      return;
    }

    config.input.globalSeed = value
    const trimmed = value.trim()
    const _value = Number(trimmed)
    if (trimmed !== '' && Number.isSafeInteger(_value) && _value >= 0) {
      config.seed.global = _value
    } else {
      config.seed.global = hashNumberFromString(value)
    }

    saveConfig()
  }

  /**
   * set fast inject mode
   */
  const onSetFastInject = async (checked: boolean) => {
    if (!config) return;

    /* try */
    if (checked === true) {
      const available = await sendToBackground({
        type: 'api.check',
        api: 'userScripts',
      }).catch((e) => {
        console.warn('Check userScripts api failed:', e)
        return false
      })
      if (available !== true) {
        message.warning(t('tip.action.enable-fail'))
        return;
      }
    }

    /* set */
    if (config.action.fastInject !== checked) {
      config.action.fastInject = checked
    }

    saveConfig()
  }

  return config ? <div>
    <ConfigItemY
      label={t('item.title.seed')}
      endContent={<TipIcon.Question content={<Md>{t('item.desc.seed')}</Md>} />}
    >
      <div className="flex gap-1">
        <Input
          className="grow"
          value={globalSeedText}
          onChange={({ target }) => onSetGlobalSeed(target.value)}
        />
        <Tooltip title={t('g.random')}>
          <Button icon={<RedoOutlined />} onClick={() => {
            const seed = genRandomSeed()
            onSetGlobalSeed(seed.toString())
          }} />
        </Tooltip>
      </div>
    </ConfigItemY>

    <ConfigItemX
      label={<Badge dot={isShowBadge}>{t('item.title.fast-inject')}</Badge>}
      endContent={<TipIcon.Question content={<ConfigDesc tags={nsImportTag} desc={t('item.desc.fast-inject', { joinArrays: '\n\n' })} />} />}
    >
      <Switch
        className="[&_.ant-switch-inner>span]:font-bold"
        checked={fastInject}
        onChange={async (v) => {
          /* 需在用户手势中直接请求权限（Firefox 要求），requestPermission 与 onSetFastInject 均不会抛出 */
          if (v) await requestPermission('userScripts')
          await onSetFastInject(v)
        }}
      />
    </ConfigItemX>

    <ConfigItemX
      label={t('item.title.cloudflare')}
      endContent={<TipIcon.Question content={<ConfigDesc desc={t('item.desc.cloudflare', { joinArrays: '\n\n' })} />} />}
    >
      <Switch
        className="[&_.ant-switch-inner>span]:font-bold"
        aria-label={t('item.title.cloudflare')}
        checked={cloudflareEnable}
        onChange={(v) => {
          if (!config.action.cloudflare) config.action.cloudflare = { enable: v }
          else config.action.cloudflare.enable = v
          saveConfig()
        }}
      />
    </ConfigItemX>

    <ConfigItemX
      label={t('item.title.cloudflare-site-pages')}
      endContent={<TipIcon.Question content={<ConfigDesc desc={t('item.desc.cloudflare-site-pages', { joinArrays: '\n\n' })} />} />}
    >
      <Switch
        className="[&_.ant-switch-inner>span]:font-bold"
        aria-label={t('item.title.cloudflare-site-pages')}
        disabled={!cloudflareEnable}
        checked={cloudflareSitePages}
        onChange={(v) => {
          if (!config.action.cloudflare) config.action.cloudflare = { enable: true, sitePages: v }
          else config.action.cloudflare.sitePages = v
          saveConfig()
        }}
      />
    </ConfigItemX>

  </div> : <Spin indicator={<LoadingOutlined spin />} />
})

export default ScriptConfigGroup