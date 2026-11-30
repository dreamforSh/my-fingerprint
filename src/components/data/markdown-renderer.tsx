import Markdown, { type Components } from "react-markdown"
import { cn } from "@/utils/style"

/**
 * 链接在新标签页打开，避免弹窗自身被导航走
 */
const components: Components = {
  a: ({ node: _, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
}

type MarkdownRendererProps = {
  className?: string
  children?: string | null | undefined;
}

/**
 * Markdown 渲染（react-markdown 及其解析器体积较大，由 markdown.tsx 按需加载）
 */
export const MarkdownRenderer = ({ className, children }: MarkdownRendererProps) => {
  return <Markdown className={cn('markdown-body max-w-64', className)} components={components}>{children}</Markdown>
}

export default MarkdownRenderer
