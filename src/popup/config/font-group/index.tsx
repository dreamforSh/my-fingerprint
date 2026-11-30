import { debounce } from "@/utils/timer";
import { AutoComplete, AutoCompleteProps, Button, Divider, Switch, Tag } from "antd";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  CheckOutlined,
  PlusOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import { FontGroupProvider, useFontGroup } from "./context";
import { useTranslation } from "react-i18next";

export const FontConfigGroup = memo(() => {
  return <FontGroupProvider>
    <div className="flex flex-col gap-4">
      <FontSwitch />
      <FontInfo />
      <Divider className="my-0" />
      <FontList />
      <FontInput />
    </div>
  </FontGroupProvider>
})

const FontSwitch = () => {
  const { t } = useTranslation()
  const { action, changeEnable } = useFontGroup()

  return <div className="flex items-center justify-between">
    <div>
      <span className="font-bold">{t('label.font.title')}</span>
      <p className="text-default-500">{t('label.font.desc')}</p>
    </div>
    <Switch
      className="[&_.ant-switch-inner>span]:font-bold"
      checked={action?.enable}
      onChange={changeEnable}
    />
  </div>
}

const FontInfo = () => {
  const { t } = useTranslation()
  const { action, supportedFonts, isSupportedFontsPending, syncFonts } = useFontGroup()

  const [isSyncFinished, setIsSyncFinished] = useState(false)

  const doSyncFonts = async () => {
    await syncFonts()
    setIsSyncFinished(true)
    setTimeout(() => setIsSyncFinished(false), 2000)
  }

  return isSupportedFontsPending ? (
    <div>{t('label.font.loading')}</div>
  ) : (
    <div className="flex items-center justify-between gap-2">
      <div>
        <span>{t('label.font.supported')}</span>
        <span><Tag className="mx-0 ml-1">{supportedFonts?.length ?? '--'}</Tag></span>
      </div>

      <div>
        <span>{t('label.font.allow-block')}</span>
        <span><Tag className="mx-0 ml-1">{action?.allowlist.length ?? '--'} / {action?.blocklist.length ?? '--'}</Tag></span>
      </div>

      <div>
        {isSyncFinished ? (
          <Tag className="mx-0 cursor-pointer" color='success'>
            <CheckOutlined /> {t('label.font.synced')}
          </Tag>
        ) : (
          <Tag className="mx-0 cursor-pointer" color='orange' onClick={doSyncFonts}>
            <SyncOutlined /> {t('label.font.sync')}
          </Tag>
        )}
      </div>
    </div>
  )
}

const FontList = () => {
  const { action, blockFont } = useFontGroup()

  return <div className="h-36 overflow-auto">
    <div className="h-full flex flex-wrap gap-1 content-start text-xs">
      {/* <Tag className="mx-0 px-2 py-0.5 cursor-pointer rounded-xl bg-warning-50 hover:bg-warning-100">恢复默认</Tag> */}
      {action?.allowlist.map((v) => (
        <Tag key={v} className="mx-0 px-2 py-0.5 rounded-xl" closeIcon onClose={() => blockFont(v)}>{v}</Tag>
      ))}
    </div>
  </div>
}

const FontInput = () => {
  const { t } = useTranslation()
  const { supportedFonts, allowFont } = useFontGroup()

  const [value, setValue] = useState('');
  const [options, setOptions] = useState<AutoCompleteProps['options']>([]);
  /* 本次按键中通过方向键 + 回车选中的候选项 */
  const selectedRef = useRef<string>()

  useEffect(() => {
    if (!supportedFonts) return
    setOptions(supportedFonts.map((value) => ({ value })))
  }, [supportedFonts])

  const onValidAdd = (input = value) => {
    const v = input.trim()
    if (!v) return
    allowFont(v)
    setValue('')
    if (supportedFonts) {
      setOptions(supportedFonts.map((value) => ({ value })))
    }
  }

  const doFilter = useCallback(debounce((input) => {
    if (!supportedFonts) return
    const lv = input.toLowerCase()
    setOptions(supportedFonts.filter((v) => v.toLowerCase().includes(lv)).map((value) => ({ value })))
  }, 300), [supportedFonts])

  return <div className="w-full">
    <div className="w-full flex gap-2">
      <AutoComplete
        placeholder={t('label.font.search')}
        value={value}
        onChange={(v) => {
          setValue(v)
          doFilter(v)
        }}
        className="w-full"
        options={options}
        onSelect={(v: string) => {
          /*
           * 回车选中高亮的候选项时，下拉列表先触发 onSelect，再触发输入框的 onKeyDown，
           * 此时 value 仍是输入了一半的文本，记录选中项供 onKeyDown 使用；鼠标选中时只填入输入框
           */
          selectedRef.current = v
          queueMicrotask(() => selectedRef.current = undefined)
        }}
        onKeyDown={({ key }) => {
          if (key !== 'Enter') return;
          const selected = selectedRef.current
          selectedRef.current = undefined
          onValidAdd(selected ?? value)
        }}
      />
      <Button
        className="shrink-0"
        icon={<PlusOutlined />}
        onClick={() => onValidAdd()}
      />
    </div>
  </div>
}