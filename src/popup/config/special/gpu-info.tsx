import { type GpuInfoOption, LocalApi } from "@/api/local"
import { useI18n } from "@/utils/hooks"
import { sharedAsync } from "@/utils/timer"
import { Form, Input, Select } from "antd"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { HookType } from '@/types/enum'
import { useHookMode } from "../context"
import { HookModeCustom } from "../ui"

type OptionType = (string & {}) | HookType

const fetchGPUInfo = sharedAsync(LocalApi.gpuInfo)

/**
 * 当前图形驱动信息
 */
export const getCurrentGpuInfo = (): GpuInfo => {
  const cvs = document.createElement('canvas')
  const gl = cvs.getContext("webgl2") ?? cvs.getContext("webgl")
  if (!gl) return {};
  const ex = gl.getExtension('WEBGL_debug_renderer_info')
  if (!ex) return {};
  return {
    vendor: gl.getParameter(ex.UNMASKED_VENDOR_WEBGL),
    renderer: gl.getParameter(ex.UNMASKED_RENDERER_WEBGL),
  }
}

const GPUInfoConfigItem = ({ }: {}) => {
  const { t, i18n, asLang } = useI18n()
  const [isOpen, setIsOpen] = useState(false)
  const [localPreset, setLocalPreset] = useState<GpuInfoOption[]>([])

  const { mode, value: modeValue = {}, setValue } = useHookMode()

  const gpuInfo = useMemo(getCurrentGpuInfo, [])

  useEffect(() => {
    fetchGPUInfo()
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

  const onChange = (v: OptionType) => {
    if (v === HookType.value) {
      setValue({ ...gpuInfo })
    } else {
      const preset = localPreset?.find(item => item.key === v);
      if (preset) {
        const { title, ...rest } = preset;
        setValue(rest)
      }
    }
  }

  return <>
    <Select<OptionType>
      open={isOpen}
      onOpenChange={setIsOpen}
      options={options}
      value={modeValue.key || mode.type}
      onChange={onChange}
    />
    <HookModeCustom>
      <Form.Item label={t('item.label.glVendor')}>
        <Input
          placeholder={gpuInfo.vendor}
          value={modeValue.vendor ?? gpuInfo.vendor}
          onChange={({ target }) => setValue({
            ...modeValue,
            key: undefined,
            vendor: target.value
          })}
          onBlur={() => {
            if (!modeValue.vendor && gpuInfo.vendor) {
              setValue({ ...modeValue, key: undefined, vendor: gpuInfo.vendor })
            }
          }}
        />
      </Form.Item>
      <Form.Item label={t('item.label.glRenderer')}>
        <Input
          placeholder={gpuInfo.renderer}
          value={modeValue.renderer ?? gpuInfo.renderer}
          onChange={({ target }) => setValue({
            ...modeValue,
            key: undefined,
            renderer: target.value
          })}
          onBlur={() => {
            if (!modeValue.renderer && gpuInfo.renderer) {
              setValue({ ...modeValue, key: undefined, renderer: gpuInfo.renderer })
            }
          }}
        />
      </Form.Item>
    </HookModeCustom>
  </>
}

export default GPUInfoConfigItem