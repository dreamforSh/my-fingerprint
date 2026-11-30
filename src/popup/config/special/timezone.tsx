import { useEffect, useMemo, useState } from "react"
import { HookType } from '@/types/enum'
import { Form, Input, Select } from "antd"
import { sharedAsync } from "@/utils/timer"
import { LocalApi, type TimeZoneOption } from "@/api/local"
import { useI18n } from "@/utils/hooks"
import { useHookMode } from "../context"
import { HookModeCustom } from "../ui"
import { isCurrentlyDST, longOffsetToReadable, timeZoneToLongOffset } from "@/utils/timezone"

type OptionType = (string & {}) | HookType

/**
 * 验证语言环境值是否有效
 */
function validateLocale(locale: Intl.LocalesArgument) {
  try {
    new Intl.DateTimeFormat(locale);
    return true;   // 有效
  } catch (e) {
    return false;  // 无效
  }
}

/**
 * 验证时区是否有效
 */
const validateTimeZone = (zone: string) => {
  try {
    Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch (e) {
    return false
  }
}


const fetchTimezones = sharedAsync(LocalApi.timezone)

const parseLocales = (text: string) => text.split(',').map((v) => v.trim()).filter(Boolean)

/**
 * 当前系统时区
 */
export const getCurrentTimeZone = (): TimeZoneInfo => {
  const opts = Intl.DateTimeFormat().resolvedOptions();
  return {
    zone: opts.timeZone,
    locales: [opts.locale],
  }
}

const TimeZoneConfigItem = ({ }: {}) => {
  const { t, i18n, asLang } = useI18n()
  const [isOpen, setIsOpen] = useState(false)
  const [localPreset, setLocalPreset] = useState<TimeZoneOption[]>([])
  const [isZoneInvalid, setIsZoneInvalid] = useState(false)
  const [isLocalesInvalid, setIsLocalesInvalid] = useState(false)

  const { mode, value: modeValue = {}, setValue } = useHookMode()

  const currentTz = useMemo(getCurrentTimeZone, [])

  const defaultLocales = currentTz.locales.join(', ');

  const locales: string[] | undefined = Array.isArray(modeValue.locales) ? modeValue.locales : undefined

  /* 语言环境输入框为受控组件：保留输入中的原始文本，配置被外部替换（如切换配置档）时同步显示 */
  const [localesText, setLocalesText] = useState(() => (locales ?? currentTz.locales).join(', '))

  useEffect(() => {
    const next = locales ?? currentTz.locales
    const parsed = parseLocales(localesText)
    /* 输入框被清空时存储的是系统默认值，保留空文本以便继续输入 */
    if (parsed.length === 0 && next.join(',') === currentTz.locales.join(',')) return;
    if (parsed.join(',') !== next.join(',')) {
      setLocalesText(next.join(', '))
    }
  }, [locales])

  useEffect(() => {
    setIsZoneInvalid(!!modeValue.zone && !validateTimeZone(modeValue.zone))
    setIsLocalesInvalid(!!locales && !locales.every(validateLocale))
  }, [modeValue.zone, locales])

  useEffect(() => {
    fetchTimezones()
      .then(setLocalPreset)
      .catch((e) => {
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
        options: localPreset
          .map((v) => ({
            ...v,
            label: asLang(v.title) ?? '',
          }))
          .sort((a, b) => a.label.localeCompare(b.label))
          .map((tz) => {
            const offset = timeZoneToLongOffset(tz.zone)
            const isDST = isCurrentlyDST(tz.zone)
            return {
              value: tz.key,
              label: `${tz.label} (${offset ? longOffsetToReadable(offset) : 'N/A'}${isDST ? `, ${t('label.timezone.daylight')}` : ''})`,
            }
          }),
      },
    ].filter(v => !!v)
  }, [i18n.language, localPreset])

  const onChange = (v: OptionType) => {
    if (v === HookType.value) {
      setValue({ ...currentTz })
    } else {
      const preset = localPreset?.find(item => item.key === v);
      if (preset) {
        const { title, ...rest } = preset;
        setValue(rest)
      }
    }
  }

  const currentOption = modeValue.key || mode.type;

  return <>
    <Select<OptionType>
      open={isOpen}
      onOpenChange={setIsOpen}
      options={options}
      value={currentOption}
      onChange={onChange}
    />
    <HookModeCustom>
      <Form.Item label={t('item.sub.tz.zone')}>
        <Input
          status={isZoneInvalid ? 'error' : undefined}
          placeholder={currentTz.zone}
          value={modeValue.zone ?? currentTz.zone}
          onChange={({ target }) => setValue({
            ...modeValue,
            key: undefined,
            zone: target.value
          })}
          onBlur={() => {
            if (!modeValue.zone) {
              setValue({ ...modeValue, key: undefined, zone: currentTz.zone })
            }
          }}
        />
        {isZoneInvalid && <p className="text-danger-500">{t('item.sub.tz.invalid-zone')}</p>}
      </Form.Item>
      <Form.Item label={t('item.sub.tz.locales')}>
        <Input
          status={isLocalesInvalid ? 'error' : undefined}
          placeholder={defaultLocales}
          value={localesText}
          onChange={({ target }) => {
            setLocalesText(target.value)
            const list = parseLocales(target.value)
            setValue({
              ...modeValue,
              key: undefined,
              locales: list.length ? list : currentTz.locales,
            })
          }}
        />
        {isLocalesInvalid && <p className="text-danger-500">{t('item.sub.tz.invalid-locales')}</p>}
      </Form.Item>
    </HookModeCustom>
  </>
}

export default TimeZoneConfigItem