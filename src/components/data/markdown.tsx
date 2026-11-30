import { lazy, memo, Suspense } from "react"
import { cn } from "@/utils/style"

/*
 * Markdown 只出现在帮助气泡等弹出层中：解析器（约 120KB）按需加载，不占用弹窗打开时的脚本解析时间
 * 弹窗空闲时会预加载（见 preloadMarkdown），第一次悬停帮助图标时通常已经就绪
 */
const loadRenderer = () => import("./markdown-renderer")
const MarkdownRenderer = lazy(loadRenderer)

/**
 * 预加载 Markdown 渲染器
 */
export const preloadMarkdown = () => {
  loadRenderer().catch(() => { })
}

type MdProps = {
  className?: string
  children?: string | null | undefined;
}

export const Md = memo(({ className, children }: MdProps) => {
  /* 加载期间先显示纯文本，弹出层不会是空白 */
  return <Suspense fallback={<div className={cn('markdown-body max-w-64 whitespace-pre-wrap', className)}>{children}</div>}>
    <MarkdownRenderer className={className}>{children}</MarkdownRenderer>
  </Suspense>
})
