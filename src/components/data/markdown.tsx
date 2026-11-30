import { memo } from "react"
import Markdown, { type Components } from "react-markdown"
import { cn } from "@/utils/style"

/**
 * 链接在新标签页打开，避免弹窗自身被导航走
 */
const components: Components = {
  a: ({ node: _, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
}

type MdProps = {
  className?: string
  children?: string | null | undefined;
}

export const Md = memo(({ className, children }: MdProps) => {
  return <Markdown className={cn('markdown-body max-w-64', className)} components={components}>{children}</Markdown>
})
