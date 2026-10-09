import React, { useMemo } from 'react'
import { Tree } from 'antd'
import { FolderOutlined } from '@ant-design/icons'
import type { ModelModule } from '../types'
import { moduleTree, type ModuleTreeNode } from '../modules'

export const ModuleBrowser = React.memo(function ModuleBrowser({ modules, selectedId, onSelect, total, rootCount }: {
  modules: ModelModule[]
  selectedId: string | null
  onSelect: (id: string | null) => void
  total: number
  rootCount: number
}) {
  const data = useMemo(() => moduleTree(modules, total, rootCount), [modules, total, rootCount])
  const selectedKey = selectedId === null ? 'all' : selectedId === '' ? 'root' : `module:${selectedId}`
  return <div className="module-browser">
    <div className="module-browser-heading">业务模块 <span>含子模块</span></div>
    <Tree<ModuleTreeNode>
      aria-label="业务模块"
      treeData={data} height={Math.min(192, (modules.length + 2) * 28)} virtual blockNode
      selectedKeys={[selectedKey]}
      defaultExpandedKeys={modules.filter(m => m.parent_id === null).map(m => `module:${m.id}`)}
      onSelect={(_keys, info) => onSelect(info.node.value)}
      titleRender={node => <span className="module-tree-title" title={node.path}>
        <FolderOutlined /><span>{node.title}</span><small>{node.count}</small>
      </span>}
    />
  </div>
})
