import { useTranslation } from "react-i18next"
import { useStorageStore } from "../stores/storage"
import { App, Button, Input, Tooltip } from "antd"
import { ApiOutlined, CheckOutlined } from '@ant-design/icons';
import { useEffect, useState } from "react";
import { useShallow } from "zustand/shallow";
import { FETCH_TIMEOUT, fetchErrorText } from "./fetch";
import { timeoutSignal } from "@/utils/net";

type SubscribeViewProps = {
  className?: string
}

/**
 * 解析订阅地址：只允许 https:// 远程地址，或扩展内置文件的相对路径（如 config.json，经 chrome.runtime.getURL 解析）
 * http:// 及其他协议（file:、data: 等）一律拒绝，返回 undefined
 */
const resolveSubscribeUrl = (raw: string): string | undefined => {
  const url = raw.trim()
  if (!url) return;

  /* 带协议（含 `xxx:` 前缀、`//` 协议相对地址）时只接受 https:// */
  if (url.includes('://') || url.startsWith('//') || /^[a-z][a-z\d+.-]*:/i.test(url)) {
    if (!/^https:\/\//i.test(url)) return;
    try {
      return new URL(url).protocol === 'https:' ? url : undefined
    } catch (_) {
      return;
    }
  }

  return chrome.runtime.getURL(url)
}

export const SubscribeView = ({ className }: SubscribeViewProps) => {
  const [t] = useTranslation()
  const [input, setInput] = useState<string>('')
  const [saveable, setSaveable] = useState(true)
  const { message } = App.useApp()

  /* 只订阅订阅地址，其余配置项的修改不会触发重渲染 */
  const { config, subscribeUrl, importStorage, saveConfigAsync } = useStorageStore(useShallow((s) => ({
    config: s.config,
    subscribeUrl: s.config?.subscribe?.url,
    importStorage: s.importStorage,
    saveConfigAsync: s.saveConfigAsync,
  })))

  useEffect(() => {
    setInput(subscribeUrl ?? '')
  }, [subscribeUrl])

  /**
   * 测试订阅目标
   */
  const testTarget = () => {
    if (!config || !input.trim()) return;
    const url = resolveSubscribeUrl(input)
    if (!url) {
      message.error(`${t('tip.subscribe.test-fail')}: ${t('tip.subscribe.invalid-url')}`)
      return;
    }
    fetch(url, { signal: timeoutSignal(FETCH_TIMEOUT) })
      .then((res) => {
        if (!res.ok) throw new Error(res.statusText || `HTTP ${res.status}`)
        return res.json()
      })
      .then((v) => {
        if (!v || typeof v !== 'object') throw new Error('Invalid JSON config')
        message.success(t('tip.subscribe.test-ok'))
      })
      .catch(e => message.error(`${t('tip.subscribe.test-fail')}: ${fetchErrorText(e)}`))
  }

  /**
   * 保存订阅地址并同步配置（留空表示关闭订阅）
   */
  const subscribeTarget = async () => {
    if (!config) return;
    const nextUrl = input.trim()

    try {
      if (nextUrl === '') {
        config.subscribe.url = ''
        await saveConfigAsync()
        message.success(t('tip.subscribe.save-ok'))
        return
      }

      const url = resolveSubscribeUrl(nextUrl)
      if (!url) {
        message.error(`${t('tip.subscribe.save-fail')}: ${t('tip.subscribe.invalid-url')}`)
        return
      }

      const res = await fetch(url, { signal: timeoutSignal(FETCH_TIMEOUT) })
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
      message.error(`${t('tip.subscribe.save-fail')}: ${fetchErrorText(e)}`)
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
