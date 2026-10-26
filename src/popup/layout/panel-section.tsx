import { cn } from "@/utils/style"

type PanelSectionProps = {
  icon?: React.ReactNode
  title: React.ReactNode
  /** 标题后的帮助图标 */
  help?: React.ReactNode
  /** 标题行右侧操作 */
  extra?: React.ReactNode
  className?: string
  bodyClassName?: string
  children?: React.ReactNode
}

/**
 * 面板分区：标题行 + 卡片内容
 */
export const PanelSection = ({ icon, title, help, extra, className, bodyClassName, children }: PanelSectionProps) => {
  return <section className={cn("flex flex-col gap-1.5", className)}>
    <div className="px-1 min-h-[24px] flex items-center gap-1.5">
      {icon && <span className="flex text-[14px] text-[--ant-color-primary]" aria-hidden>{icon}</span>}
      <h3 className="m-0 text-[13px] leading-[20px] font-bold truncate">{title}</h3>
      {help}
      {extra && <div className="ml-auto shrink-0 flex items-center gap-1">{extra}</div>}
    </div>
    {children != null && <div className={cn("px-3 py-2 rounded-lg bg-[--ant-color-bg-container]", bodyClassName)}>
      {children}
    </div>}
  </section>
}

/**
 * 键值行
 */
export const InfoRow = ({ label, children, className }: {
  label: React.ReactNode
  children?: React.ReactNode
  className?: string
}) => {
  return <div className={cn(
    "py-1.5 flex items-start justify-between gap-3 text-[13px] leading-[20px]",
    "border-0 border-b border-solid border-[--ant-color-split] last:border-b-0",
    className,
  )}>
    <span className="shrink-0 text-[--ant-color-text-secondary]">{label}</span>
    <div className="min-w-0 text-end break-all">{children}</div>
  </div>
}

export default PanelSection
