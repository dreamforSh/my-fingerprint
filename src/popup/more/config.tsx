import { App, Button, Tooltip } from "antd";
import {
  CopyOutlined,
  DownloadOutlined,
  SnippetsOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useShallow } from "zustand/shallow";
import { useStorageStore } from "../stores/storage";
import VariablePopconfirm from "@/components/feedback/var-popconfirm";
import { requestPermission } from "@/utils/browser";

export type MoreConfigViewProps = {
  className?: string
}

const parseConfigJson = (text: string): DeepPartial<LocalStorage> => {
  const data = JSON.parse(text)
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Invalid JSON config object')
  }
  return data
}

export const MoreConfigView = ({ className }: MoreConfigViewProps) => {
  const [t] = useTranslation()
  const { message } = App.useApp()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const { storage, importStorage } = useStorageStore(useShallow((s) => ({
    storage: s.storage,
    importStorage: s.importStorage
  })))

  const getExportJson = () => {
    /* 通信标识只在本次浏览器会话内有效，不导出 */
    const { channel: _, ...exported } = storage ?? {} as LocalStorage
    return JSON.stringify(exported, null, 2)
  }

  const fileExport = () => {
    try {
      const blob = new Blob([getExportJson()], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `my-fingerprint-config.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      message.success(t('tip.config.export-ok'))
    } catch (err: any) {
      message.error(`${t('tip.config.export-fail')}: ${err?.message}`)
    }
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const text = await file.text()
      const data = parseConfigJson(text)
      await importStorage(data)
      message.success(t('tip.config.import-ok'))
    } catch (err: any) {
      message.error(`${t('tip.config.import-fail')}: ${err?.message}`)
    }
  }

  /*
   * 剪贴板权限必须在点击处理中第一时间同步请求（Firefox 要求在用户手势内调用 permissions.request，先 await 检查会被拒绝）
   * 已授权时 request 直接返回 true，不会弹窗
   */
  const clipboardExport = async () => {
    const granted = await requestPermission('clipboardWrite')
    if (!granted) {
      message.error(`${t('tip.config.export-fail')}: ${t('tip.permission.denied')}`)
      return;
    }

    await navigator.clipboard.writeText(getExportJson())
      .then(() => message.success(t('tip.config.export-ok')))
      .catch((err) => message.error(`${t('tip.config.export-fail')}: ${err?.message}`))
  }

  const clipboardImport = async () => {
    const granted = await requestPermission('clipboardRead')
    if (!granted) {
      message.error(`${t('tip.config.import-fail')}: ${t('tip.permission.denied')}`)
      return;
    }

    await navigator.clipboard.readText()
      .then(async (text) => {
        const data = parseConfigJson(text)
        await importStorage(data);
        message.success(t('tip.config.import-ok'));
      })
      .catch((err) => {
        message.error(`${t('tip.config.import-fail')}: ${err?.message}`)
      })
  }

  return <section className={className}>
    <input
      ref={fileInputRef}
      type="file"
      accept=".json,application/json"
      className="hidden"
      onChange={handleFileChange}
    />
    <Tooltip title={t('label.json')}>
      <Button icon={<DownloadOutlined />} onClick={fileExport}>{t('label.config-export')}</Button>
    </Tooltip>
    <VariablePopconfirm
      tooltip={t('label.json')}
      title={t('tip.config.override-current')}
      onConfirm={() => fileInputRef.current?.click()}>
      <Button icon={<UploadOutlined />}>{t('label.config-import')}</Button>
    </VariablePopconfirm>
    <Tooltip title={t('label.json')}>
      <Button icon={<CopyOutlined />} onClick={clipboardExport}>{t('label.clipboard-export')}</Button>
    </Tooltip>
    <VariablePopconfirm
      tooltip={t('label.json')}
      title={t('tip.config.override-current')}
      onConfirm={clipboardImport}>
      <Button icon={<SnippetsOutlined />}>{t('label.clipboard-import')}</Button>
    </VariablePopconfirm>
  </section>
}

export default MoreConfigView