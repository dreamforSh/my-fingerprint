import { Spin } from "antd"
import { LoadingOutlined } from '@ant-design/icons'
import { useEffect, useState } from "react"
import { cn } from "@/utils/style"

type LoadingProps = {
  className?: string
  /** 延迟显示（毫秒）：本地数据通常几毫秒就绪，延迟后再显示可避免转圈一闪而过 */
  delay?: number
}

/**
 * 加载占位：先占住空间（避免内容出现时布局跳动），超过延迟仍未就绪才淡入加载指示
 */
export const Loading = ({ className, delay = 200 }: LoadingProps) => {
  const [visible, setVisible] = useState(delay <= 0)

  useEffect(() => {
    if (delay <= 0) return;
    const timer = setTimeout(() => setVisible(true), delay)
    return () => clearTimeout(timer)
  }, [delay])

  return <div className={cn("h-full min-h-[64px] flex-center", className)} role="status" aria-busy="true">
    {visible && <Spin className="animate-fade-in" indicator={<LoadingOutlined spin />} />}
  </div>
}

export default Loading
