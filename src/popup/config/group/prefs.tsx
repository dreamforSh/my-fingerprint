import { useTranslation } from "react-i18next"
import { useStorageStore } from "@/popup/stores/storage"
import TipIcon from "@/components/data/tip-icon"
import { memo, useMemo } from "react";
import { Select } from "antd";
import Loading from "@/components/feedback/loading";
import { usePrefsStore } from "@/popup/stores/prefs";
import { ConfigDesc, ConfigItemY } from "../item";
import { useShallow } from "zustand/shallow";
import { logManager } from "@/utils/log";

const LANG_OPTIONS = [
  {
    label: '中文',
    value: 'zh-CN'
  },
  {
    label: 'English',
    value: 'en-US'
  },
  {
    label: '한국어',
    value: 'ko-KR'
  }
]

const LOG_LEVEL_OPTIONS = [
  { label: '1 - DEBUG', value: 'DEBUG' },
  { label: '2 - INFO', value: 'INFO' },
  { label: '3 - WARN', value: 'WARN' },
  { label: '4 - ERROR', value: 'ERROR' },
  { label: '5 - NONE', value: 'NONE' }
]

const nsImportTag = ['unsupport-import']

export const PrefsConfigGroup = memo(() => {
  const [t, i18n] = useTranslation()

  /* 订阅本组实际显示的字段，其余配置项的修改不会触发重渲染 */
  const { config, logLevel, saveConfig } = useStorageStore(useShallow((s) => ({
    config: s.config,
    logLevel: s.config?.prefs?.logLevel,
    saveConfig: s.saveConfig,
  })))

  const prefs = usePrefsStore(useShallow((s) => ({
    language: s.language,
    theme: s.theme,
    setLanguage: s.setLanguage,
    setTheme: s.setTheme,
  })))

  const themeOptions = useMemo(() => [
    {
      label: t('item.theme.system'),
      value: 'system'
    }, {
      label: t('item.theme.light'),
      value: 'light'
    }, {
      label: t('item.theme.dark'),
      value: 'dark'
    }
  ], [i18n.language])

  return config ? <div>

    <ConfigItemY
      label={t('item.title.e-language')}
      endContent={<TipIcon.Question content={<ConfigDesc tags={nsImportTag} desc={t('item.desc.e-language')} />} />}
    >
      <Select
        options={LANG_OPTIONS}
        value={prefs.language}
        onChange={(value) => {
          config.prefs.language = value
          saveConfig()
          prefs.setLanguage(value).catch((e) => console.warn('Switch language failed:', e))
        }}
      />
    </ConfigItemY>

    <ConfigItemY
      label={t('item.title.theme')}
      endContent={<TipIcon.Question content={<ConfigDesc tags={nsImportTag} desc={t('item.desc.theme')} />} />}
    >
      <Select
        options={themeOptions}
        value={prefs.theme}
        onChange={(value) => {
          config.prefs.theme = value
          saveConfig()
          prefs.setTheme(value)
        }}
      />
    </ConfigItemY>

    <ConfigItemY
      label={t('item.title.log-level')}
      endContent={<TipIcon.Question content={<ConfigDesc tags={nsImportTag} desc={t('item.desc.log-level')} />} />}
    >
      <Select
        options={LOG_LEVEL_OPTIONS}
        value={logLevel}
        onChange={(value) => {
          config.prefs.logLevel = value
          saveConfig()
          logManager.setLevel(value);
        }}
      />
    </ConfigItemY>

  </div> : <Loading />
})

export default PrefsConfigGroup