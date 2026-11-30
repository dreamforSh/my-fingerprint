import { Tabs, Tag } from "antd";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FpNoticePanel } from "./fp";
import { sendToTab } from "@/utils/message";
import TipIcon from "@/components/data/tip-icon";
import IframeNoticePanel from "./iframe";
import { Md } from "@/components/data/markdown";

/** 记录是否相同（键与计数都一致） */
const isSameRecord = (a: Record<string, number>, b: Record<string, number>) => {
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  for (const k of ka) {
    if (a[k] !== b[k]) return false
  }
  return true
}

const getRecordCount = (record: Record<string, number>) => {
  let count = 0
  for (const key of Object.keys(record)) {
    count += record[key]
  }
  return count > 99 ? '99+' : String(count)
}

type NoticePanelProps = {
  tab?: chrome.tabs.Tab
  /** 面板是否处于显示状态，未显示时暂停轮询 */
  active?: boolean
}

export const NoticePanel = ({ tab, active = true }: NoticePanelProps) => {
  const [t] = useTranslation();
  const [fpNotice, setFpNotice] = useState<Record<string, number>>({})
  const [iframeNotice, setIframeNotice] = useState<Record<string, number>>({})

  useEffect(() => {
    const tabId = tab?.id
    if (tabId == null || !active) return;

    let timer: ReturnType<typeof setInterval> | undefined

    const pullData = () => {
      /* fp notice */
      sendToTab(tabId, { type: 'notice.get.fp' })
        .then((data) => setFpNotice((prev) => isSameRecord(prev, data ?? {}) ? prev : (data ?? {})))
        .catch(() => { })
      /* iframe notice */
      sendToTab(tabId, { type: 'notice.get.iframe' })
        .then((data) => setIframeNotice((prev) => isSameRecord(prev, data ?? {}) ? prev : (data ?? {})))
        .catch(() => { })
    }

    /* 面板可见时立即拉取一次并开始轮询，弹窗隐藏时暂停 */
    const start = () => {
      if (timer !== undefined || document.hidden) return;
      pullData()
      timer = setInterval(pullData, 3000)
    }

    const stop = () => {
      if (timer === undefined) return;
      clearInterval(timer)
      timer = undefined
    }

    const onVisibilityChange = () => document.hidden ? stop() : start()

    start()
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [tab?.id, active])

  /* 四角圆角的卡片：顶部为胶囊式二级标签栏，帮助图标位于标签栏右侧 */
  return <div className='h-full flex flex-col rounded-lg overflow-hidden bg-[--ant-color-bg-container]'>
    <Tabs
      className="pill-tabs pill-tabs-sm h-full [&>.ant-tabs-nav]:!m-2 [&>.ant-tabs-nav]:!mb-1"
      size='small'
      tabBarExtraContent={<TipIcon.Question placement='bottomRight' content={<Md>{t('desc.record', { joinArrays: '\n\n' })}</Md>} />}
      items={[
        {
          key: '1',
          label: `${t('e.fp-record')} (${getRecordCount(fpNotice)})`,
          children: <FpNoticePanel notice={fpNotice} />,
        },
        {
          key: '2',
          label: `${t('e.iframe-record')} (${getRecordCount(iframeNotice)})`,
          children: <IframeNoticePanel notice={iframeNotice} />,
        }
      ].map((v) => ({
        ...v,
        className: 'overflow-hidden'
      }))}
    />
  </div>
}