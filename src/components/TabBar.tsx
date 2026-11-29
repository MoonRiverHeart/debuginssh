import { Maximize2, Minimize2, Plus, Settings, Sparkles, X } from 'lucide-react'
import type { Tab } from '../types'
import { IconButton } from './ui'

export function TabBar({
  tabs,
  activeId,
  collapsed,
  onSelect,
  onClose,
  onAdd,
  onToggleSidebar,
  onOpenSettings,
  onToast,
}: {
  tabs: Tab[]
  activeId: string
  collapsed: boolean
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onAdd: () => void
  onToggleSidebar: () => void
  onOpenSettings: () => void
  onToast: (text: string) => void
}) {
  return (
    <div className="tabbar">
      <div className="tabs" role="tablist" aria-label="工作标签">
        {tabs.map((tab, i) => (
          <div
            key={tab.id}
            role="tab"
            aria-selected={tab.id === activeId}
            tabIndex={0}
            className={`tab ${tab.id === activeId ? 'active' : ''}`}
            onClick={() => onSelect(tab.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') onSelect(tab.id)
            }}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault()
                onClose(tab.id)
              }
            }}
          >
            <span className="tab-index">{i + 1}</span>
            {tab.kind === 'terminal' && tab.status ? <span className={`tab-status ${tab.status}`} /> : null}
            <span className="tab-title" title={tab.title}>
              {tab.title}
            </span>
            <button
              type="button"
              className="tab-close"
              aria-label={`关闭 ${tab.title}`}
              onClick={(e) => {
                e.stopPropagation()
                onClose(tab.id)
              }}
            >
              <X size={13} />
            </button>
          </div>
        ))}
        <button type="button" className="tab-add" aria-label="新标签页" title="新标签页" onClick={onAdd}>
          <Plus size={19} strokeWidth={1.6} />
        </button>
      </div>

      <div className="tabbar-actions">
        <IconButton
          label={collapsed ? '放大工作区' : '缩小工作区'}
          onClick={onToggleSidebar}
          active={collapsed}
        >
          {collapsed ? <Maximize2 size={17} strokeWidth={1.7} /> : <Minimize2 size={17} strokeWidth={1.7} />}
        </IconButton>
        <IconButton label="AI Copilot" onClick={() => onToast('AI Copilot 不在本演示版本中开放')}>
          <Sparkles size={17} strokeWidth={1.7} />
        </IconButton>
        <IconButton label="设置" onClick={onOpenSettings}>
          <Settings size={18} strokeWidth={1.7} />
        </IconButton>
      </div>
    </div>
  )
}
