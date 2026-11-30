import { Component, type ErrorInfo, type ReactNode } from "react"
import { Button } from "antd"
import { ReloadOutlined, WarningOutlined } from '@ant-design/icons'
import { useTranslation } from "react-i18next"

const getErrorMessage = (error: unknown) => {
  if (error instanceof Error) return error.message || error.name
  return String(error)
}

/**
 * 出错时的兜底界面：显示错误信息与重新加载按钮
 */
const ErrorFallback = ({ error }: { error: unknown }) => {
  const [t] = useTranslation()
  return <div role="alert" className="w-80 p-4 flex flex-col items-center gap-3 text-center">
    <WarningOutlined className="text-[28px] text-[--ant-color-error]" />
    <div className="text-[14px] font-bold">{t('tip.crash.title')}</div>
    <pre className="m-0 w-full max-h-40 overflow-auto p-2 rounded text-left text-[12px] leading-[18px] whitespace-pre-wrap break-all bg-[--ant-color-fill-quaternary] text-[--ant-color-text-secondary]">
      {getErrorMessage(error)}
    </pre>
    <Button type="primary" icon={<ReloadOutlined />} onClick={() => location.reload()}>
      {t('tip.crash.reload')}
    </Button>
  </div>
}

type ErrorBoundaryProps = {
  children?: ReactNode
}

type ErrorBoundaryState = {
  hasError: boolean
  error?: unknown
}

/**
 * 错误边界：子组件渲染出错（如配置格式异常）时显示兜底界面，避免整个弹窗白屏
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { hasError: true, error }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('Popup render error:', error, info.componentStack)
  }

  render() {
    if (this.state.hasError) {
      return <ErrorFallback error={this.state.error} />
    }
    return this.props.children
  }
}

export default ErrorBoundary
