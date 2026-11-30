import { Plus, Settings, X } from 'lucide-react'
import type { Tab } from '../types'
import { IconButton } from './ui'

export function TabBar({
  tabs,
  activeId,
  onSelect,
  onClose,
  onAdd,
  onReconnect,
  onOpenSettings,
}: {
  tabs: Tab[]
  activeId: string
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onAdd: () => void
  onReconnect?: (id: string) => void
  onOpenSettings: () => void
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
            onDoubleClick={() => {
              if (tab.kind === 'terminal' && tab.status === 'closed' && onReconnect) {
                onReconnect(tab.id)
              }
            }}
            title={
              tab.kind === 'terminal' && tab.status === 'closed'
                ? `${tab.title}（已断开，双击重新连接）`
                : tab.title
            }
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
        <IconButton label="设置" onClick={onOpenSettings}>
          <Settings size={18} strokeWidth={1.7} />
        </IconButton>
      </div>
    </div>
  )
}
