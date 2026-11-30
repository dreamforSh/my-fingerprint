import { useDebounceCallback } from "@/utils/hooks"
import { Button, Input, Popconfirm, Segmented, Tooltip } from "antd"
import { useCallback, useEffect, useMemo, useState } from "react"
import {
  ClearOutlined,
  GlobalOutlined,
  PlusOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import WhitelistItem from "./item";
import { type MessageInstance } from "antd/es/message/interface";
import { useTranslation } from "react-i18next";
import { useStorageStore } from "../stores/storage";
import { useShallow } from "zustand/shallow";
import { existParentDomain, existChildDomain } from "@/utils/base";
import { normalizeDomain } from "@/utils/url";
import { useChangeCount } from "@/utils/hooks/change";
import { cn } from "@/utils/style";

export type WhitelistProps = {
  msgApi?: MessageInstance
}

export const PoliciesView = (props: WhitelistProps) => {
  const [t] = useTranslation()
  const [filterValue, setFilterValue] = useState('')
  const [addValue, setAddValue] = useState('')
  const [confirmContent, setConfirmContent] = useState<string>()
  /* 最近添加的域名：列表中滑入并高亮，片刻后恢复普通样式 */
  const [recentlyAdded, setRecentlyAdded] = useState<string>()

  useEffect(() => {
    if (!recentlyAdded) return;
    const timer = setTimeout(() => setRecentlyAdded(undefined), 1500)
    return () => clearTimeout(timer)
  }, [recentlyAdded])

  const debounceSetFilterValue = useDebounceCallback((value: string) => {
    setFilterValue(value.trim())
  })

  const { version, policies, savePolicies } = useStorageStore(useShallow((s) => ({
    version: s.version,
    policies: s.policies,
    savePolicies: s.savePolicies,
  })))

  const isBlacklistMode = !!policies?.isBlacklistMode

  const siteList = useMemo(() => {
    if (!policies) return [];
    return policies.isBlacklistMode ? policies.blacklist : policies.whitelist
  }, [version, policies])

  const filteredList = useMemo(() => {
    return siteList.filter((item) => item.includes(filterValue))
  }, [version, siteList, filterValue])

  const addItemHelper = () => {
    if (!policies) return;
    const hostname = normalizeDomain(addValue)
    if (!hostname) {
      props.msgApi?.error(t('tip.action.input-hostname'))
      return;
    }
    if (siteList.includes(hostname)) {
      /* 域名重复 */
      props.msgApi?.error(t('tip.domain.exist'))
    } else if (existParentDomain(siteList, hostname)) {
      /* 存在父域名 */
      props.msgApi?.error(t('tip.domain.parent-exist'))
    } else if (existChildDomain(siteList, hostname)) {
      /* 子域名存在 */
      setConfirmContent(hostname)
    } else {
      /* 直接添加 */
      addItem(hostname)
    }
  }

  const addItem = (item: string, removeChildren = false) => {
    if (!policies) return;
    if (removeChildren) {
      const suffix = '.' + item
      for (let i = siteList.length - 1; i >= 0; i--) {
        if (('.' + siteList[i]).endsWith(suffix)) {
          siteList.splice(i, 1)
        }
      }
    }
    siteList.push(item)
    setAddValue('')
    setRecentlyAdded(item)
    savePolicies()
  }

  /* 引用稳定：列表项已 memo，删除或过滤时其余行不必重新渲染 */
  const deleteItem = useCallback((item: string) => {
    if (!policies) return;
    const idx = siteList.indexOf(item)
    if (idx !== -1) {
      siteList.splice(idx, 1)
      savePolicies()
    }
  }, [policies, siteList, savePolicies])

  const cleanItem = () => {
    if (!policies) return;
    siteList.length = 0
    savePolicies()
  }

  const switchIsBlacklistMode = (isBlacklistMode: boolean) => {
    if (!policies) return;
    policies.isBlacklistMode = isBlacklistMode
    savePolicies()
  }

  /* 数量变化时弹跳一下 */
  const countChanges = useChangeCount(siteList.length)

  const emptyTip = siteList.length === 0 ?
    (isBlacklistMode ? t('label.policies.empty-inject') : t('label.policies.empty-exclude')) :
    t('tip.data.empty')

  return <section className="h-full flex flex-col gap-2">
    <Segmented<boolean>
      block
      value={isBlacklistMode}
      onChange={switchIsBlacklistMode}
      options={[
        { value: false, label: t('label.policies.exclude-only') },
        { value: true, label: t('label.policies.inject-only') },
      ]}
    />
    <div className="grow min-h-0 flex flex-col rounded-lg overflow-hidden bg-[--ant-color-bg-container]">
      <div className="p-2 flex items-center gap-2 border-0 border-b border-solid border-[--ant-color-split]">
        <Input
          variant="filled"
          allowClear
          prefix={<SearchOutlined className="text-[--ant-color-text-tertiary]" />}
          placeholder={t('label.policies.search')}
          aria-label={t('label.policies.search')}
          onChange={({ target }) => debounceSetFilterValue(target.value)} />
        <span key={countChanges} className={cn("shrink-0 inline-block text-[12px] tabular-nums text-[--ant-color-text-secondary]", countChanges > 0 && "animate-pop")}>
          {t('label.policies.count', { count: siteList.length })}
        </span>
        <Popconfirm title={t('tip.domain.remove-all')}
          placement='bottomRight'
          okText={t('g.confirm')}
          cancelText={t('g.cancel')}
          okType='danger'
          disabled={siteList.length === 0}
          onConfirm={cleanItem}
        >
          <Tooltip title={t('label.policies.clear')} placement="topRight">
            <Button
              type="text"
              danger
              icon={<ClearOutlined />}
              disabled={siteList.length === 0}
              aria-label={t('label.policies.clear')} />
          </Tooltip>
        </Popconfirm>
      </div>
      {filteredList.length ?
        <ul className="m-0 p-1 list-none overflow-y-auto no-scrollbar grow">
          {filteredList.map((item) => <WhitelistItem key={item} item={item} filterValue={filterValue} isNew={item === recentlyAdded} onDelete={deleteItem} />)}
        </ul> :
        <div className="grow px-6 flex flex-col items-center justify-center gap-2 text-center text-[12px] leading-[18px] text-[--ant-color-text-tertiary] animate-fade-in">
          <GlobalOutlined className="text-[28px] text-[--ant-color-text-quaternary]" />
          {emptyTip}
        </div>}
      <div className="p-2 border-0 border-t border-solid border-[--ant-color-split]">
        {/* 输入框与按钮分开排列，四角都是圆角 */}
        <div className="w-full flex gap-2">
          <Input value={addValue} placeholder={t('label.policies.add')}
            aria-label={t('label.policies.add')}
            onChange={({ target }) => setAddValue(target.value)}
            onKeyDown={({ key }) => key === 'Enter' && addValue.trim() && addItemHelper()} />
          <Popconfirm
            disabled={!confirmContent}
            title={t('tip.domain.remove-child')}
            placement='topRight'
            open={!!confirmContent}
            onOpenChange={(open) => !open && setConfirmContent(undefined)}
            onConfirm={() => {
              if (!confirmContent) return;
              addItem(confirmContent, true)
              setConfirmContent(undefined)
            }}
            onCancel={() => setConfirmContent(undefined)}
            okText={t('g.confirm')}
            cancelText={t('g.cancel')}
            okType='danger' >
            <Button className="shrink-0" type="primary" icon={<PlusOutlined />} aria-label={t('label.policies.add')}
              disabled={!addValue.trim()} onClick={!confirmContent ? addItemHelper : undefined} />
          </Popconfirm>
        </div>
      </div>
    </div>
  </section>
}

export default PoliciesView
