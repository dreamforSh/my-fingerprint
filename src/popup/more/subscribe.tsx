import { useTranslation } from "react-i18next"
import { useStorageStore } from "../stores/storage"
import { App, Button, Input, Tooltip } from "antd"
import { ApiOutlined, CheckOutlined } from '@ant-design/icons';
import { useEffect, useState } from "react";
import { useShallow } from "zustand/shallow";

type SubscribeViewProps = {
  className?: string
}

const resolveSubscribeUrl = (raw: string) => {
  const url = raw.trim()
  return url.includes("://") ? url : chrome.runtime.getURL(url)
}

export const SubscribeView = ({ className }: SubscribeViewProps) => {
  const [t] = useTranslation()
  const [input, setInput] = useState<string>('')
  const [saveable, setSaveable] = useState(true)
  const { message } = App.useApp()

  const { config, importStorage, saveConfigAsync } = useStorageStore(useShallow((s) => ({
    version: s.version,
    config: s.config,
    importStorage: s.importStorage,
    saveConfigAsync: s.saveConfigAsync,
  })))

  useEffect(() => {
    const url = config?.subscribe.url ?? ''
    setInput(url)
  }, [config?.subscribe.url])

  /**
   * 测试订阅目标
   */
  const testTarget = () => {
    if (!config || !input.trim()) return;
    fetch(resolveSubscribeUrl(input))
      .then((res) => {
        if (!res.ok) throw new Error(res.statusText || `HTTP ${res.status}`)
        return res.json()
      })
      .then((v) => {
        if (!v || typeof v !== 'object') throw new Error('Invalid JSON config')
        message.success(t('tip.subscribe.test-ok'))
      })
      .catch(e => message.error(`${t('tip.subscribe.test-fail')}: ${e}`))
  }

  /**
   * 保存订阅地址并同步配置（留空表示关闭订阅）
   */
  const subscribeTarget = async () => {
    if (!config) return;
    const nextUrl = input.trim()

    if (nextUrl === '') {
      config.subscribe.url = ''
      await saveConfigAsync()
      message.success(t('tip.subscribe.save-ok'))
      return
    }

    try {
      const res = await fetch(resolveSubscribeUrl(nextUrl))
      if (!res.ok) throw new Error(res.statusText || `HTTP ${res.status}`)
      const data = await res.json()
      if (!data || typeof data !== 'object') {
        throw new Error('Invalid JSON config')
      }

      /* 保留用户刚刚填写的订阅地址，不被远端模板中的 subscribe.url 覆盖 */
      if (data.config && typeof data.config === 'object') {
        data.config = {
          ...data.config,
          subscribe: { url: nextUrl },
        }
      } else {
        data.config = { subscribe: { url: nextUrl } }
      }

      await importStorage(data)
      message.success(t('tip.subscribe.save-ok'))
    } catch (e) {
      message.error(`${t('tip.subscribe.save-fail')}: ${e}`)
    }
  }

  return <section className={className}>
    <div className="flex justify-center items-center gap-1">
      <Input
        placeholder="config.json"
        value={input}
        onChange={({ target }) => setInput(target.value)}
      />
      <div>
        <Tooltip title={t('tip.subscribe.save')}>
          <Button icon={<CheckOutlined />} disabled={!saveable} onClick={() => {
            setTimeout(() => setSaveable(true), 1000);
            setSaveable(false);
            subscribeTarget()
          }} />
        </Tooltip>
      </div>
      <div>
        <Tooltip title={t('tip.subscribe.test')} >
          <Button
            icon={<ApiOutlined />}
            disabled={input.trim() === ''}
            onClick={testTarget}
          />
        </Tooltip>
      </div>
    </div>
  </section>
}

export default SubscribeView
