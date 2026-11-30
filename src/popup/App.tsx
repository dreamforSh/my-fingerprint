import { Badge, Layout, Tabs, type TabsProps, message } from "antd"
import { Suspense, lazy, useEffect, useRef, useState, type ComponentType, type CSSProperties } from "react"
import { useTranslation } from "react-i18next"
import { useShallow } from "zustand/shallow"

import {
  AppstoreOutlined,
  ControlOutlined,
  EnvironmentOutlined,
  EyeOutlined,
  GlobalOutlined,
} from '@ant-design/icons';

import { useStorageStore } from "./stores/storage";
import { usePrefsStore } from "./stores/prefs";
import PopupHeader from "./layout/header";
import SiteCard from "./layout/site-card";
import Loading from "@/components/feedback/loading";
import { preloadMarkdown } from "@/components/data/markdown";

import { logManager } from '@/utils/log';
import { cn } from "@/utils/style";

const TAB_KEYS = ['record', 'config', 'policies', 'ip', 'more'] as const
type TabKey = typeof TAB_KEYS[number]

/*
 * 各标签页面板按需加载：弹窗打开时只解析当前标签页用到的代码，
 * 其余面板在空闲时预加载，第一次切换过去时通常已经就绪
 */
const panelLoaders: Record<TabKey, () => Promise<{ default: ComponentType<any> }>> = {
  record: () => import('./record').then((m) => ({ default: m.NoticePanel })),
  config: () => import('./config'),
  policies: () => import('./policies'),
  ip: () => import('./ip').then((m) => ({ default: m.IpModulePanel })),
  more: () => import('./more'),
}

/* 同一面板只发起一次加载：预加载与 React.lazy 共用同一个 Promise */
const panelPromises: Partial<Record<TabKey, Promise<{ default: ComponentType<any> }>>> = {}
const loadPanel = (key: TabKey) => (panelPromises[key] ??= panelLoaders[key]())

const NoticePanel = lazy(() => loadPanel('record'))
const FConfig = lazy(() => loadPanel('config'))
const PoliciesView = lazy(() => loadPanel('policies'))
const IpModulePanel = lazy(() => loadPanel('ip'))
const MoreView = lazy(() => loadPanel('more'))

const normalizeTab = (key?: string): TabKey => (TAB_KEYS as readonly string[]).includes(key ?? '') ? key as TabKey : TAB_KEYS[0]

/* 模块加载时就开始加载上次停留的标签页，与首屏渲染并行 */
loadPanel(normalizeTab(usePrefsStore.getState().tab)).catch(() => { })

/*
 * 弹窗一打开就开始读取配置与当前标签页（不等首屏渲染完成后的 effect），
 * 与语言包加载、首屏渲染并行，站点卡片与记录面板的数据更早就绪
 */
const activeTabPromise: Promise<chrome.tabs.Tab | undefined> = chrome.tabs.query({ active: true, currentWindow: true })
  .then((tabs) => tabs[0])
  .catch((e) => {
    console.warn('Query active tab failed:', e)
    return undefined
  })
Promise.resolve(useStorageStore.getState().loadStorage()).catch((e) => console.warn('Load storage failed:', e))

const onIdle = (fn: () => void) => {
  const ric = (window as any).requestIdleCallback as ((cb: () => void, opts?: { timeout: number }) => number) | undefined
  if (ric) ric(fn, { timeout: 1500 })
  else setTimeout(fn, 300)
}

/**
 * 面板内容：进入时按切换方向淡入并轻微平移（只用 opacity / transform，交给合成器处理）
 */
const PaneContent = ({ children }: { children: React.ReactNode }) => {
  /* 动画放在 Suspense 内：内容就绪时才挂载并播放；切回已打开过的标签页时，面板从隐藏变为显示，动画同样会重新播放 */
  return <Suspense fallback={<Loading />}>
    <div className="h-full animate-pane-in">
      {children}
    </div>
  </Suspense>
}

function Application() {
  const [t] = useTranslation()
  const [tab, setTab] = useState<chrome.tabs.Tab>()

  const [messageApi, contextHolder] = message.useMessage();

  /* 只订阅根组件实际用到的派生值，避免每次配置修改（version 递增）都重渲染整个弹窗 */
  const { isShowConfigBadge, logLevel } = useStorageStore(useShallow((s) => ({
    isShowConfigBadge: !!s.config && !s.config.action?.fastInject,
    logLevel: s.config?.prefs?.logLevel,
  })))

  const { activeKey, setActiveKey } = usePrefsStore(useShallow((s) => ({
    activeKey: s.tab,
    setActiveKey: s.setTab,
  })))

  const currentKey = normalizeTab(activeKey)

  /* 切换方向：向右切换时内容从右侧进入，向左切换时从左侧进入 */
  const prevIndexRef = useRef(TAB_KEYS.indexOf(currentKey))
  const [direction, setDirection] = useState(0)
  const onTabChange = (key: string) => {
    const next = TAB_KEYS.indexOf(normalizeTab(key))
    setDirection(next > prevIndexRef.current ? 1 : next < prevIndexRef.current ? -1 : 0)
    prevIndexRef.current = next
    setActiveKey(key)
  }

  useEffect(() => {
    activeTabPromise.then(setTab)

    /* 首屏完成后空闲时预加载其余面板与帮助气泡的 Markdown 渲染器 */
    onIdle(() => {
      for (const key of TAB_KEYS) loadPanel(key).catch(() => { })
      preloadMarkdown()
    })
  }, [])

  useEffect(() => {
    if (logLevel) {
      logManager.setLevel(logLevel);
    }
  }, [logLevel])

  const tabItems: TabsProps['items'] = [
    {
      key: 'record',
      icon: <EyeOutlined />,
      label: t('nav.record'),
      children: <PaneContent><NoticePanel tab={tab} active={currentKey === 'record'} /></PaneContent>,
    },
    {
      key: 'config',
      icon: <ControlOutlined />,
      label: <Badge dot={isShowConfigBadge} offset={[4, 0]}>{t('nav.config')}</Badge>,
      children: <PaneContent><FConfig /></PaneContent>,
    },
    {
      key: 'policies',
      icon: <GlobalOutlined />,
      label: t('nav.policies'),
      children: <PaneContent><PoliciesView msgApi={messageApi} /></PaneContent>,
    },
    {
      key: 'ip',
      icon: <EnvironmentOutlined />,
      label: t('nav.ip'),
      children: <PaneContent><IpModulePanel /></PaneContent>,
    },
    {
      key: 'more',
      icon: <AppstoreOutlined />,
      label: t('nav.more'),
      children: <PaneContent><MoreView /></PaneContent>,
    },
  ]

  return (
    <Layout className="w-80 p-[8px] flex flex-col gap-[8px]">
      {contextHolder}

      <PopupHeader />

      <SiteCard tab={tab} />

      <Tabs
        className={cn(
          "h-[450px] [&>.ant-tabs-nav]:mb-2",
          "[&>.ant-tabs-nav_.ant-tabs-nav-list]:w-full [&>.ant-tabs-nav_.ant-tabs-tab]:flex-1 [&>.ant-tabs-nav_.ant-tabs-tab]:justify-center",
          "[&>.ant-tabs-nav_.ant-tabs-tab-icon]:!me-1",
        )}
        style={{ '--pane-shift': `${direction * 10}px`, '--pane-rise': direction ? '0px' : '4px' } as CSSProperties}
        size='small'
        tabBarGutter={0}
        activeKey={currentKey}
        onChange={onTabChange}
        items={tabItems} />

    </Layout>
  )
}

export default Application
