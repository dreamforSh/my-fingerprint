import { Tree, type TreeDataNode } from 'antd';
import { useEffect, useState } from 'react';
import { FpNoticeItem } from './fp-item';
import { useTranslation } from 'react-i18next';

type FpNoticePanelProps = {
  notice?: Record<string, number>
}

export const FpNoticePanel = function ({ notice }: FpNoticePanelProps) {
  const [t] = useTranslation()
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const [treeData, setTreeData] = useState<TreeDataNode[]>([]);
  const [hasInit, setHasInit] = useState(false)

  const totalCount = (prefix: string) => {
    let count = 0;
    const dotPrefix = prefix + '.'
    for (const key in notice) {
      if (key === prefix || key.startsWith(dotPrefix)) {
        count += notice[key]
      }
    }
    return count;
  }

  useEffect(() => {
    if (!notice) {
      setTreeData([])
      return;
    }

    const keys = Object.keys(notice)
    if (keys.length === 0) {
      setTreeData([])
      return;
    }

    const rootNodes: Record<string, TreeDataNode> = {}
    const nodeMap = new Map<string, TreeDataNode>()

    for (const fullPath of keys) {
      const count = notice[fullPath]
      const paths = fullPath.split('.')
      let parentKey = ''
      let parentNode: TreeDataNode | undefined;

      for (let i = 0; i < paths.length; i++) {
        const path = paths[i]
        let currKey: string;
        let currNode: TreeDataNode | undefined;

        // 准备key
        if (i === 0) {
          currKey = path
        } else {
          currKey = `${parentKey}.${path}`;
        }

        // 准备node
        currNode = nodeMap.get(currKey)
        if (!currNode) {
          if (i === paths.length - 1) {
            // 叶子节点
            currNode = {
              key: currKey,
              title: <FpNoticeItem title={path} count={count} isRoot={i === 0} />,
              isLeaf: true,
            }
          } else {
            // 非叶子节点
            currNode = {
              key: currKey,
              title: <FpNoticeItem title={path} count={totalCount(currKey)} isRoot={i === 0} />,
              children: [],
            }
          }
        }

        // 添加到树
        const pc = parentNode?.children
        if (i !== 0 && pc && !pc.some(v => v.key === currNode?.key)) {
          pc.push(currNode)
        }
        else if (i === 0 && !rootNodes[currNode.key as any]) {
          rootNodes[currNode.key as any] = currNode
        }

        // 准备下次遍历
        nodeMap.set(currKey, currNode)
        parentKey = currKey;
        parentNode = currNode;
      }
    }

    const { strong, weak, other, ...rest } = rootNodes
    setTreeData([
      strong,
      weak,
      other,
      ...Object.values(rest),
    ].filter(v => !!v))

    if (!hasInit) {
      setHasInit(true)
      setExpandedKeys(Object.keys(rootNodes))
    }
  }, [notice])

  return <div className='h-full flex flex-col'>
    {treeData.length === 0 ?
      <div className='grow flex justify-center items-center text-[--ant-color-text-tertiary] animate-fade-in'>{t('tip.data.empty')}</div> :
      <Tree.DirectoryTree
        className='grow p-1 overflow-auto no-scrollbar [&_.ant-tree-treenode]:before:rounded'
        showIcon={false}
        blockNode
        treeData={treeData}
        expandedKeys={expandedKeys}
        onExpand={setExpandedKeys as any}
      />}
  </div>
}