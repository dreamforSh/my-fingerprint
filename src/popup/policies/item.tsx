import { Highlight } from '@/components/data/highlight'
import { Button } from "antd"
import {
  DeleteOutlined,
} from '@ant-design/icons';
import { useTranslation } from 'react-i18next';

export type WhitelistItemProps = {
  item: string
  filterValue: string
  onDelete?: (item: string) => void
}

export const WhitelistItem = ({ item, filterValue, onDelete }: WhitelistItemProps) => {
  const [t] = useTranslation()

  return <li className={
    'group px-3 h-8 flex items-center gap-2 duration-150 hover:bg-[--ant-color-fill-quaternary] ' +
    'border-0 border-b border-solid border-[--ant-color-split] last:border-b-0'
  }>
    <div className="flex-1 min-w-0">
      <Highlight
        className='font-mono text-[13px] truncate block'
        text={item}
        keyword={filterValue}
        ignoreCase
      />
    </div>
    <Button
      className='shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
      type='text'
      size='small'
      danger
      icon={<DeleteOutlined />}
      aria-label={t('label.policies.remove', { domain: item })}
      onClick={() => onDelete?.(item)}
    />
  </li>
}

export default WhitelistItem
