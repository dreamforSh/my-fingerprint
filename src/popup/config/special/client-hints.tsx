import { useTranslation } from "react-i18next"
import { Button, Checkbox, Collapse, CollapseProps, Input, Select, Tooltip } from "antd"
import { RedoOutlined } from '@ant-design/icons'
import { useI18n } from "@/utils/hooks"
import { useEffect, useMemo, useState } from "react"
import { HookType } from '@/types/enum'
import { sharedAsync } from "@/utils/timer"
import { ClientHintsOption, LocalApi } from "@/api/local"
import { HookModeCustom } from "../ui"
import { useHookMode } from "../context"
import Loading from "@/components/feedback/loading"

const userAgentData: any = (navigator as any).userAgentData;

type OptionType = (string & {}) | HookType

type UserAgentInput = {
  ua: ClientHintsInfo['ua']
  uaData: Omit<ClientHintsInfo['uaData'], 'formFactors' | 'versions'> & {
    formFactors: string
    versions: string
  }
}

const versionsToArr = (v?: string) => {
  if (!v) return [];
  const arr = v.split(',').map(v => v.trim()).filter(Boolean)
  return arr.map(v => {
    const [brand, version] = v.split('=').map(v => v.trim())
    return {
      brand,
      version,
    }
  })
}

const versionsToStr = (v?: any[]) => {
  if (!v) return '';
  return v.map(v => `${v.brand}=${v.version ?? ''}`).join(',\n')
}

const formFactorsToArr = (v?: string) => {
  if (!v) return [];
  return v.split(',').map(v => v.trim()).filter(Boolean)
}

const formFactorsToStr = (v?: any[]) => {
  if (!v) return '';
  return v.join(', ')
}

const getUaData = async () => {
  if (userAgentData) {
    const data = await userAgentData.getHighEntropyValues([
      "architecture",
      "bitness",
      "formFactor",
      "model",
      "platform",
      "platformVersion",
      'formFactors',
      "wow64",
      "uaFullVersion",
      "brands",
      "fullVersionList",
    ])
    return data;
  }
}

const fetchClientHints = sharedAsync(LocalApi.clientHints)

/**
 * 当前 ClientHints 信息
 */
export const getCurrentClientHints = async (): Promise<ClientHintsInfo | undefined> => {
  const data = await getUaData()
  if (!data) return;
  return {
    ua: {
      userAgent: navigator.userAgent,
      appVersion: navigator.appVersion,
      platform: navigator.platform,
    },
    uaData: {
      arch: data.architecture,
      bitness: data.bitness,
      mobile: data.mobile,
      model: data.model,
      platform: data.platform,
      platformVersion: data.platformVersion,
      formFactors: data.formFactors,
      wow64: data.wow64,
      uaFullVersion: data.uaFullVersion,
      versions: data.fullVersionList,
    }
  }
}

/**
 * 配置模块
 */
const ClientHintsConfigItem = ({ }: {}) => {
  const { t, i18n, asLang } = useI18n()
  const [isOpen, setIsOpen] = useState(false)
  const [localPreset, setLocalPreset] = useState<ClientHintsOption[]>([])
  const [uaInfo, setUaInfo] = useState<ClientHintsInfo>()

  const { mode, value: modeValue = {}, setValue } = useHookMode()

  useEffect(() => {
    getCurrentClientHints()
      .then(info => info && setUaInfo(info))
      .catch((e) => console.warn(e));
    fetchClientHints()
      .then((data) => {
        setLocalPreset(data)
      }).catch((e) => {
        console.warn(e)
      })
  }, [])

  const options = useMemo(() => {
    return [
      {
        label: <span>{t('g.special')}</span>,
        title: 'special',
        options: [
          {
            value: HookType.value,
            label: t('type.' + HookType[HookType.value]),
          },
        ],
      },
      localPreset && {
        label: <span>{t('g.preset')}</span>,
        title: 'preset',
        options: localPreset.map((v) => ({
          value: v.key,
          label: asLang(v.title),
        })),
      },
    ].filter(v => !!v)
  }, [i18n.language, localPreset])

  /* 深拷贝默认值与预设，避免之后的编辑改动到它们本身（否则“重置”会恢复成被改过的值） */
  const onChange = (v: OptionType) => {
    if (v === HookType.value) {
      if (uaInfo) setValue(structuredClone(uaInfo))
    } else {
      const preset = localPreset?.find(item => item.key === v);
      if (preset) {
        const { title, ...rest } = preset;
        setValue(structuredClone(rest))
      }
    }
  }

  if (!userAgentData) {
    return <></>
  }

  return uaInfo ? <>
    <Select<OptionType>
      open={isOpen}
      onOpenChange={setIsOpen}
      options={options}
      value={modeValue.key || mode.type}
      onChange={onChange}
    />
    <HookModeCustom>
      <ConfigContentView defaultValues={uaInfo} />
    </HookModeCustom>
  </> : <Loading />
}

/**
 * 配置组
 */
const ConfigContentView = ({ defaultValues }: {
  defaultValues: ClientHintsInfo
}) => {
  const { value: modeValue, setValue } = useHookMode()

  /* 依赖当前值：切换预设后重置时，保留的另一半必须是当前预设的数据，而不是上一个预设的 */
  const items = useMemo<CollapseProps['items']>(() => {
    const current = modeValue ?? {}

    const resetUserAgent = () => {
      setValue({
        ...current,
        key: undefined,
        ua: structuredClone(defaultValues.ua),
      })
    }

    const resetUserAgentData = () => {
      setValue({
        ...current,
        key: undefined,
        uaData: structuredClone(defaultValues.uaData),
      })
    }

    return [
      {
        key: '1',
        label: 'UserAgent',
        children: <UserAgentView defaultValues={defaultValues} />,
        extra: <ResetButton onPress={resetUserAgent} />,
      },
      {
        key: '2',
        label: 'UserAgentData',
        children: <UserAgentDataView defaultValues={defaultValues} />,
        extra: <ResetButton onPress={resetUserAgentData} />,
      },
    ].map((v) => ({
      ...v,
      className: 'mb-2 last:mb-0 bg-default-100 !border-none !rounded [&_.ant-collapse-content]:bg-default-100',
    }))
  }, [modeValue, defaultValues, setValue]);

  return <div>
    <Collapse
      bordered={false}
      accordion
      size="small"
      className="bg-default-50 overflow-auto no-scrollbar border-none"
      items={items}
    />
  </div>
}

const ResetButton = ({ onPress }: {
  onPress?: () => void
}) => {
  const { t } = useTranslation()
  return <Tooltip title={t('g.reset')}>
    <Button
      size="small"
      className="group size-[22px]"
      icon={<RedoOutlined className="transition-transform duration-300 ease-out-expo group-hover:rotate-180" />}
      onClick={(e) => {
        e.stopPropagation()
        onPress?.()
      }}
    />
  </Tooltip>
}

/**
 * 不可变更新：生成新的值对象写回配置，不修改原对象（原对象可能与默认值、预设或其他配置共享引用）
 */
const UserAgentView = ({ defaultValues }: {
  defaultValues: ClientHintsInfo
}) => {
  const { value, setValue } = useHookMode()

  const raw = defaultValues.ua;
  const data = value?.ua;

  const patch = (next: Partial<ClientHintsInfo['ua']>) => {
    setValue({
      ...value,
      key: undefined,
      ua: { ...value?.ua, ...next },
    })
  }

  return data && <div className="grid grid-cols-[auto_1fr] gap-y-1 gap-x-2 items-center [&>label]:text-right">
    <label>userAgent</label>
    <Input
      placeholder={raw.userAgent}
      value={data.userAgent ?? raw.userAgent}
      onChange={({ target }) => patch({ userAgent: target.value })}
      onBlur={() => {
        if (!data.userAgent) patch({ userAgent: raw.userAgent })
      }}
    />

    <label>appVersion</label>
    <Input
      placeholder={raw.appVersion}
      value={data.appVersion ?? raw.appVersion}
      onChange={({ target }) => patch({ appVersion: target.value })}
      onBlur={() => {
        if (!data.appVersion) patch({ appVersion: raw.appVersion })
      }}
    />

    <label>platform</label>
    <Input
      placeholder={raw.platform}
      value={data.platform ?? raw.platform}
      onChange={({ target }) => patch({ platform: target.value })}
      onBlur={() => {
        if (!data.platform) patch({ platform: raw.platform })
      }}
    />
  </div>
}

const UserAgentDataView = ({ defaultValues }: {
  defaultValues: ClientHintsInfo
}) => {
  const { value, setValue } = useHookMode()

  const raw = defaultValues.uaData;
  const data = value?.uaData;

  const [formFactorsText, setFormFactorsText] = useState(() => formFactorsToStr(data?.formFactors ?? raw.formFactors))
  const [versionsText, setVersionsText] = useState(() => versionsToStr(data?.versions ?? raw.versions))

  useEffect(() => {
    const nextFf = data?.formFactors ?? raw.formFactors
    if (formFactorsToArr(formFactorsText).join(',') !== (nextFf ?? []).join(',')) {
      setFormFactorsText(formFactorsToStr(nextFf))
    }
  }, [data?.formFactors])

  useEffect(() => {
    const nextVers = data?.versions ?? raw.versions
    if (JSON.stringify(versionsToArr(versionsText)) !== JSON.stringify(nextVers ?? [])) {
      setVersionsText(versionsToStr(nextVers))
    }
  }, [data?.versions])

  const patch = (next: Partial<ClientHintsInfo['uaData']>) => {
    setValue({
      ...value,
      key: undefined,
      uaData: { ...value?.uaData, ...next },
    })
  }

  return data && <div className="flex flex-col gap-1">
    <div className="grid grid-cols-[auto_1fr] gap-y-1 gap-x-2 items-center [&>label]:text-right">
      <label>mobile</label>
      <div>
        <Checkbox
          checked={data.mobile ?? raw.mobile}
          onChange={({ target }: any) => {
            patch({ mobile: target.checked })
          }}
        />
      </div>

      <label>arch</label>
      <Input
        placeholder={raw.arch}
        value={data.arch ?? raw.arch}
        onChange={({ target }) => {
          patch({ arch: target.value })
        }}
      />

      <label>bitness</label>
      <Input
        placeholder={raw.bitness}
        value={data.bitness ?? raw.bitness}
        onChange={({ target }) => {
          patch({ bitness: target.value })
        }}
      />

      <label>platform</label>
      <Input
        placeholder={raw.platform}
        value={data.platform ?? raw.platform}
        onChange={({ target }) => {
          patch({ platform: target.value })
        }}
      />

      <label>platformVersion</label>
      <Input
        placeholder={raw.platformVersion}
        value={data.platformVersion ?? raw.platformVersion}
        onChange={({ target }) => {
          patch({ platformVersion: target.value })
        }}
      />

      <label>model</label>
      <Input
        placeholder={raw.model}
        value={data.model ?? raw.model}
        onChange={({ target }) => {
          patch({ model: target.value })
        }}
      />

      <label>formFactors</label>
      <Input
        placeholder={formFactorsToStr(raw.formFactors)}
        value={formFactorsText}
        onChange={({ target }) => {
          setFormFactorsText(target.value)
          patch({ formFactors: formFactorsToArr(target.value) })
        }}
      />

      <label>uaFullVersion</label>
      <Input
        placeholder={raw.uaFullVersion}
        value={data.uaFullVersion ?? raw.uaFullVersion}
        onChange={({ target }) => {
          patch({ uaFullVersion: target.value })
        }}
      />
    </div>

    <div>
      <label className="mb-1">versions</label>
      <Input.TextArea
        size="small"
        autoSize={{
          minRows: 3,
          maxRows: 3,
        }}
        placeholder={versionsToStr(raw.versions)}
        value={versionsText}
        onChange={({ target }) => {
          setVersionsText(target.value)
          patch({ versions: versionsToArr(target.value) })
        }}
      />
    </div>
  </div>
}

export default ClientHintsConfigItem