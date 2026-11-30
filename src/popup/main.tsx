import React from 'react'
import ReactDOM from 'react-dom/client'
import Application from './App'
import './index.css'
import { initI18n } from '@/locales'
import { App, ConfigProvider } from 'antd'
import { usePrefsStore } from './stores/prefs'
import ErrorBoundary from '@/components/feedback/error-boundary'

function MainApp() {
  /* 只订阅主题配置（含系统深浅色与减少动态效果偏好），切换标签页等其他偏好变化不会重渲染整个应用 */
  const themeConfig = usePrefsStore((s) => s.getThemeConfig())

  return <ConfigProvider theme={themeConfig}>
    <App>
      <ErrorBoundary>
        <Application />
      </ErrorBoundary>
    </App>
  </ConfigProvider>
}

/* 先加载当前语言的语言包再渲染：首屏直接是用户的语言，不会先闪一下英文 */
initI18n().catch((e) => console.warn('Load language failed:', e)).finally(() => {
  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      <MainApp />
    </React.StrictMode>,
  )
})
