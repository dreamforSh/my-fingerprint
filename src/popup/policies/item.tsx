import { Highlight } from '@/components/data/highlight'
import { Button } from "antd"
import {
  DeleteOutlined,
} from '@ant-design/icons';
import { memo, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/utils/style';

export type WhitelistItemProps = {
  item: string
  filterValue: string
  /** 刚添加的项：滑入、短暂高亮并滚动到可见位置 */
  isNew?: boolean
  onDelete?: (item: string) => void
}

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** 删除动画的最长时间：动画未触发结束事件时（如被系统设置禁用）兜底移除 */
const LEAVE_TIMEOUT = 400

export const WhitelistItem = memo(({ item, filterValue, isNew, onDelete }: WhitelistItemProps) => {
  const [t] = useTranslation()
  const ref = useRef<HTMLLIElement>(null)
  const [leaving, setLeaving] = useState(false)
  const removedRef = useRef(false)

  useEffect(() => {
    if (isNew) ref.current?.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }, [isNew])

  /* 删除：先播放淡出收起动画，结束后再真正移除，下方的行平滑上移而不是瞬间跳动 */
  const remove = () => {
    if (removedRef.current) return;
    removedRef.current = true
    onDelete?.(item)
  }

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(remove, LEAVE_TIMEOUT)
    return () => clearTimeout(timer)
  }, [leaving])

  return <li
    ref={ref}
    onAnimationEnd={(e) => {
      if (leaving && e.animationName === 'rowOut') remove()
    }}
    className={cn(
      'group px-2 h-8 flex items-center gap-2 rounded-md transition-colors duration-150 hover:bg-[--ant-color-fill-quaternary]',
      leaving ? 'animate-row-out overflow-hidden pointer-events-none' :
        /* 新增项不使用 content-visibility，保证滚动定位准确 */
        isNew ? 'animate-row-in' : 'cv-row',
    )}>
    <div className="flex-1 min-w-0">
      <Highlight
        className='font-mono text-[13px] truncate block'
        text={item}
        keyword={filterValue}
        ignoreCase
      />
    </div>
    <Button
      className='shrink-0 opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-visible:opacity-100'
      type='text'
      size='small'
      danger
      icon={<DeleteOutlined />}
      aria-label={t('label.policies.remove', { domain: item })}
      onClick={() => setLeaving(true)}
    />
  </li>
})

export default WhitelistItem
