import { Highlight } from '@/components/data/highlight'
import { Button } from "antd"
import {
  DeleteOutlined,
} from '@ant-design/icons';
import { memo, useEffect, useRef } from 'react';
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

export const WhitelistItem = memo(({ item, filterValue, isNew, onDelete }: WhitelistItemProps) => {
  const [t] = useTranslation()
  const ref = useRef<HTMLLIElement>(null)

  useEffect(() => {
    if (isNew) ref.current?.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }, [isNew])

  return <li ref={ref} className={cn(
    'group px-3 h-8 flex items-center gap-2 transition-colors duration-150 hover:bg-[--ant-color-fill-quaternary]',
    'border-0 border-b border-solid border-[--ant-color-split] last:border-b-0',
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
      onClick={() => onDelete?.(item)}
    />
  </li>
})

export default WhitelistItem
