import { useMemo, useState } from 'react'
import {
  Download,
  Folder,
  FolderPlus,
  Pencil,
  Play,
  Plus,
  Server,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import type { Connection } from '../types'
import { EmptyState, SearchField, StatusDot, TypeBadge } from './ui'

export function Connections({
  connections,
  groups,
  onConnect,
  onEdit,
  onDelete,
  onNew,
  onToast,
}: {
  connections: Connection[]
  groups: { id: string; name: string; count: number }[]
  onConnect: (c: Connection) => void
  onEdit: (c: Connection) => void
  onDelete: (id: string) => void
  onNew: () => void
  onToast: (text: string) => void
}) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('all')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [fabOpen, setFabOpen] = useState(false)
  const [confirm, setConfirm] = useState<Connection | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return connections.filter((c) => {
      const inGroup = group === 'all' || c.group === groups.find((g) => g.id === group)?.name
      const hit =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.host.toLowerCase().includes(q) ||
        c.note.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q)
      return inGroup && hit
    })
  }, [connections, group, groups, query])

  const currentGroup = groups.find((g) => g.id === group)?.name ?? '全部连接'

  return (
    <div className="page" style={{ position: 'relative' }}>
      <header className="page-header">
        <div className="page-heading">
          <span className="page-heading-icon">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="m8 8-4 4 4 4" />
              <path d="m16 8 4 4-4 4" />
            </svg>
          </span>
          <div>
            <h1>连接管理器</h1>
          </div>
        </div>
        <SearchField value={query} onChange={setQuery} placeholder="筛选连接..." />
      </header>

      <div className="split-card">
        <aside className="group-panel">
          <button
            type="button"
            className={`group-item ${group === 'all' ? 'active' : ''}`}
            onClick={() => setGroup('all')}
          >
            <Server size={18} strokeWidth={1.7} />
            全部连接
            <span className="group-count">{connections.length}</span>
          </button>
          {groups
            .filter((g) => g.id !== 'all')
            .map((g) => (
              <button
                type="button"
                key={g.id}
                className={`group-item ${group === g.id ? 'active' : ''}`}
                onClick={() => setGroup(g.id)}
              >
                <Folder size={18} strokeWidth={1.7} />
                {g.name}
                <span className="group-count">
                  {connections.filter((c) => c.group === g.name).length}
                </span>
              </button>
            ))}
          <button
            type="button"
            className="group-item"
            onClick={() => onToast('新建分组：演示版已内置 3 个分组')}
            style={{ marginTop: 4, color: 'var(--text-3)' }}
          >
            <FolderPlus size={18} strokeWidth={1.7} />
            新建分组
          </button>
        </aside>

        <section className="table-panel">
          {filtered.length === 0 ? (
            <EmptyState
              icon={<Server size={24} />}
              title={query ? '没有匹配的连接' : '暂无连接'}
              hint={query ? '试试更换关键词或切换分组' : '点击右下角的 + 新建第一个连接'}
            />
          ) : (
            <table className="data-table">
              <colgroup>
                <col style={{ width: '24%' }} />
                <col style={{ width: '21%' }} />
                <col style={{ width: '7%' }} />
                <col style={{ width: '11%' }} />
                <col style={{ width: '11%' }} />
                <col style={{ width: '15%' }} />
                <col style={{ width: '11%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>名称</th>
                  <th>主机</th>
                  <th>端口</th>
                  <th>用户</th>
                  <th>类型</th>
                  <th>备注</th>
                  <th style={{ textAlign: 'right' }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((c) => (
                  <tr
                    key={c.id}
                    className={selected.has(c.id) ? 'selected' : ''}
                    onDoubleClick={() => onConnect(c)}
                  >
                    <td className="cell-name">
                      <div className="name-row">
                        <StatusDot status={c.status} />
                        <span className="name-text">{c.name}</span>
                      </div>
                      <div className="name-meta">{c.group}</div>
                    </td>
                    <td className="mono">{c.host}</td>
                    <td className="mono">{c.port}</td>
                    <td className="mono">{c.username}</td>
                    <td>
                      <TypeBadge type={c.type} />
                    </td>
                    <td style={{ color: 'var(--text-3)' }}>{c.note}</td>
                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="row-action"
                          title="连接"
                          aria-label={`连接 ${c.name}`}
                          onClick={() => onConnect(c)}
                        >
                          <Play size={14} />
                        </button>
                        <button
                          type="button"
                          className="row-action"
                          title="编辑"
                          aria-label={`编辑 ${c.name}`}
                          onClick={() => onEdit(c)}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className="row-action danger"
                          title="删除"
                          aria-label={`删除 ${c.name}`}
                          onClick={() => setConfirm(c)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <footer className="page-footer">
        <span>© 2026 DebugInSSH. MIT Licensed.</span>
        <div className="footer-stats">
          <span>
            <b>{connections.length}</b> 个连接
          </span>
          <span>
            <b>{groups.length - 1}</b> 个分组
          </span>
          <span>{currentGroup}</span>
        </div>
      </footer>

      <button
        type="button"
        className={`fab ${fabOpen ? 'open' : ''}`}
        aria-label="更多操作"
        onClick={() => setFabOpen(!fabOpen)}
      >
        <Plus size={26} strokeWidth={1.8} />
      </button>
      {fabOpen ? (
        <div className="fab-menu">
          <button type="button" onClick={() => { setFabOpen(false); onNew() }}>
            <Plus size={15} /> 新建连接
          </button>
          <button type="button" onClick={() => { setFabOpen(false); onToast('新建分组：演示版已内置 3 个分组') }}>
            <FolderPlus size={15} /> 新建分组
          </button>
          <button type="button" onClick={() => { setFabOpen(false); onToast('已导入 0 个连接（演示）') }}>
            <Download size={15} /> 导入连接
          </button>
          <button type="button" onClick={() => { setFabOpen(false); onToast('已导出 8 个连接（演示）') }}>
            <Upload size={15} /> 导出连接
          </button>
        </div>
      ) : null}

      {confirm ? (
        <div className="overlay" onClick={() => setConfirm(null)}>
          <div
            className="dialog"
            style={{ width: 430, height: 'auto', minHeight: 0 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dialog-header" style={{ height: 58, minHeight: 58 }}>
              <div className="dialog-logo" style={{ color: 'var(--danger)', background: 'var(--danger-soft)' }}>
                <Trash2 size={17} />
              </div>
              <div className="dialog-title" style={{ fontSize: 16 }}>删除连接</div>
              <button type="button" className="dialog-close" onClick={() => setConfirm(null)}>
                <X size={18} />
              </button>
            </div>
            <div style={{ padding: '22px 24px' }}>
              <div style={{ fontSize: 13.5, lineHeight: 1.7 }}>
                确定删除 <b>{confirm.name}</b> 吗？该连接的本地配置会被移除，不会影响远端服务器。
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 24 }}>
                <button type="button" className="btn btn-ghost" onClick={() => setConfirm(null)}>
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => {
                    onDelete(confirm.id)
                    setConfirm(null)
                  }}
                >
                  删除
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
