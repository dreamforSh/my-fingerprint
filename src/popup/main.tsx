import React, { useEffect } from 'react'
import ReactDOM from 'react-dom/client'
import Application from './App'
import './index.css'
import '@/locales'
import { App, ConfigProvider } from 'antd'
import { usePrefsStore } from './stores/prefs'
import ErrorBoundary from '@/components/feedback/error-boundary'

function MainApp() {
  /* 只订阅主题配置，切换标签页等其他偏好变化不会重渲染整个应用 */
  const themeConfig = usePrefsStore((s) => s.getThemeConfig())

  useEffect(() => {
    usePrefsStore.getState().initLanguage()
  }, [])

  return <ConfigProvider theme={themeConfig}>
    <App>
      <ErrorBoundary>
        <Application />
      </ErrorBoundary>
    </App>
  </ConfigProvider>
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <MainApp />
  </React.StrictMode>,
)
