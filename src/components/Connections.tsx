import { useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  Download,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Server,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import type { Connection, ConnectionStatus, ConnectionType } from '../types'
import { EmptyState, StatusDot, TypeBadge } from './ui'
import { connectionPortLabel } from '../features'

type TypeFilter = 'all' | ConnectionType
type StatusFilter = 'all' | ConnectionStatus

const TYPE_FILTERS: { id: TypeFilter; label: string }[] = [
  { id: 'all', label: '全部类型' },
  { id: 'SSH/SFTP', label: 'SSH' },
  { id: 'Telnet', label: 'Telnet' },
  { id: 'FTP', label: 'FTP' },
]

const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: '全部状态' },
  { id: 'online', label: '在线' },
  { id: 'idle', label: '空闲' },
  { id: 'offline', label: '离线' },
]

export function Connections({
  connections,
  groups,
  onConnect,
  onEdit,
  onDelete,
  onNew,
  onImport,
  onToast,
}: {
  connections: Connection[]
  groups: { id: string; name: string; count: number }[]
  onConnect: (c: Connection) => void
  onEdit: (c: Connection) => void
  onDelete: (id: string) => void
  onNew: () => void
  onImport: (connections: Connection[]) => void
  onToast: (text: string) => void
}) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('all')
  const [type, setType] = useState<TypeFilter>('all')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [confirm, setConfirm] = useState<Connection | null>(null)
  const importRef = useRef<HTMLInputElement>(null)

  function exportConnections() {
    const blob = new Blob([JSON.stringify(connections, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `debuginssh-connections-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
    onToast(`已导出 ${connections.length} 个连接`)
  }

  function importConnections(file: File) {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result))
        if (!Array.isArray(parsed)) throw new Error('文件不是连接列表')
        const valid = parsed.filter(
          (item): item is Connection =>
            item && typeof item.id === 'string' && typeof item.host === 'string' && typeof item.username === 'string',
        )
        if (!valid.length) throw new Error('没有可导入的连接')
        onImport(valid)
      } catch (error) {
        onToast(error instanceof Error ? error.message : '导入失败')
      } finally {
        if (importRef.current) importRef.current.value = ''
      }
    }
    reader.readAsText(file)
  }

  const groupFilters = useMemo(
    () =>
      groups
        .filter((g) => g.id !== 'all')
        .map((g) => ({
          ...g,
          count: connections.filter((c) => c.group === g.name).length,
        })),
    [connections, groups],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return connections.filter((c) => {
      const inGroup = group === 'all' || c.group === groups.find((g) => g.id === group)?.name
      const inType = type === 'all' || c.type === type
      const inStatus = status === 'all' || c.status === status
      const hit =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.host.toLowerCase().includes(q) ||
        c.note.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q)
      return inGroup && inType && inStatus && hit
    })
  }, [connections, group, groups, query, status, type])

  const currentGroup = groups.find((g) => g.id === group)?.name ?? '全部连接'
  const activeFilters = (group !== 'all' ? 1 : 0) + (type !== 'all' ? 1 : 0) + (status !== 'all' ? 1 : 0) + (query.trim() ? 1 : 0)

  function clearFilters() {
    setQuery('')
    setGroup('all')
    setType('all')
    setStatus('all')
  }

  return (
    <div className="page connections-page">
      <header className="page-header conn-header">
        <div className="page-heading">
          <span className="page-heading-icon">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="m8 8-4 4 4 4" />
              <path d="m16 8 4 4-4 4" />
            </svg>
          </span>
          <div>
            <h1>连接管理器</h1>
            <p className="page-heading-sub">
              全部连接一次呈现，用下面的过滤器快速缩小范围。双击卡片直接进入终端。
            </p>
          </div>
        </div>
        <div className="conn-header-actions">
          <label className="search-field conn-search">
            <Search size={17} strokeWidth={1.8} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索名称、主机、用户或备注..."
              aria-label="筛选连接"
            />
            {query ? (
              <button type="button" className="mini-btn" aria-label="清空" onClick={() => setQuery('')}>
                <X size={14} />
              </button>
            ) : null}
          </label>
          <button
            type="button"
            className="icon-btn conn-tool"
            title="导入连接"
            aria-label="导入连接"
            onClick={() => importRef.current?.click()}
          >
            <Download size={16} />
          </button>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) importConnections(file)
            }}
          />
          <button
            type="button"
            className="icon-btn conn-tool"
            title="导出连接"
            aria-label="导出连接"
            onClick={exportConnections}
          >
            <Upload size={16} />
          </button>
          <button type="button" className="btn btn-primary conn-new" onClick={onNew}>
            <Plus size={16} />
            新建连接
          </button>
        </div>
      </header>

      <section className="conn-toolbar" aria-label="连接过滤器">
        <div className="conn-group-row" role="group" aria-label="按分组筛选">
          <button
            type="button"
            className={`conn-chip ${group === 'all' ? 'active' : ''}`}
            onClick={() => setGroup('all')}
          >
            全部
            <span className="conn-chip-count">{connections.length}</span>
          </button>
          {groupFilters.map((g) => (
            <button
              type="button"
              key={g.id}
              className={`conn-chip ${group === g.id ? 'active' : ''}`}
              onClick={() => setGroup(g.id)}
            >
              {g.name}
              <span className="conn-chip-count">{g.count}</span>
            </button>
          ))}
        </div>

        <div className="conn-tool-row">
          <div className="conn-seg" role="group" aria-label="按类型筛选">
            {TYPE_FILTERS.map((t) => (
              <button
                type="button"
                key={t.id}
                className={type === t.id ? 'active' : ''}
                onClick={() => setType(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="conn-select-wrap">
            <span className="conn-select-label">状态</span>
            <select
              className="conn-select"
              aria-label="按状态筛选"
              value={status}
              onChange={(e) => setStatus(e.target.value as StatusFilter)}
            >
              {STATUS_FILTERS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            <ChevronDown size={14} className="conn-select-chevron" />
          </div>

          <span className="conn-result">
            {activeFilters > 0 ? (
              <>
                显示 <b>{filtered.length}</b> / {connections.length} 个连接
                <button type="button" className="conn-clear" onClick={clearFilters}>
                  <RotateCcw size={12} /> 清除筛选
                </button>
              </>
            ) : (
              <>
                共 <b>{connections.length}</b> 个连接 · {currentGroup}
              </>
            )}
          </span>
        </div>
      </section>

      <div className="conn-scroll">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<Server size={24} />}
            title="没有匹配的连接"
            hint="试试更换关键词，或放宽分组、类型和状态筛选。"
            action={
              <button type="button" className="btn btn-ghost" onClick={clearFilters}>
                <RotateCcw size={14} /> 清除全部筛选
              </button>
            }
          />
        ) : (
          <div className="conn-grid">
            {filtered.map((c) => (
              <article
                key={c.id}
                className={`conn-card ${c.status}`}
                onDoubleClick={() => onConnect(c)}
                aria-label={`${c.name}，${c.username}@${c.host}:${connectionPortLabel(c.type, c.port)}`}
              >
                <div className="conn-card-top">
                  <span
                    className="conn-avatar"
                    style={{ color: c.color, background: `${c.color}1f`, borderColor: `${c.color}3d` }}
                  >
                    <Server size={17} strokeWidth={1.8} />
                  </span>
                  <div className="conn-identity">
                    <div className="conn-name">
                      <StatusDot status={c.status} />
                      <span>{c.name}</span>
                      {c.favorite ? <Star size={12} className="conn-favorite" fill="currentColor" /> : null}
                    </div>
                    <div className="conn-group">{c.group}</div>
                  </div>
                  <TypeBadge type={c.type} />
                </div>

                <div className="conn-address">
                  <span className="conn-user">{c.username}@</span>
                  <span className="conn-host mono">{c.host}</span>
                  <span className="conn-port">:{connectionPortLabel(c.type, c.port)}</span>
                </div>

                <p className="conn-note">{c.note || '未填写备注'}</p>

                <div className="conn-meta">
                  <span className={`conn-status-text ${c.status}`}>
                    {c.status === 'online' ? '在线' : c.status === 'idle' ? '空闲' : '离线'}
                  </span>
                  <i />
                  <span>{c.latency != null ? `${c.latency} ms` : '—'}</span>
                  <i />
                  <span>{c.lastUsed ?? '从未连接'}</span>
                </div>

                <div className="conn-card-foot">
                  <button
                    type="button"
                    className="conn-connect"
                    onClick={() => onConnect(c)}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    <Play size={13} fill="currentColor" />
                    连接
                  </button>
                  <div className="conn-card-actions" onDoubleClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      title="编辑"
                      aria-label={`编辑 ${c.name}`}
                      onClick={() => onEdit(c)}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      className="danger"
                      title="删除"
                      aria-label={`删除 ${c.name}`}
                      onClick={() => setConfirm(c)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <footer className="page-footer">
        <span>© 2026 DebugInSSH. MIT Licensed.</span>
        <div className="footer-stats">
          <span>
            <b>{connections.length}</b> 个连接
          </span>
          <span>
            <b>{groupFilters.length}</b> 个分组
          </span>
          <span>{currentGroup}</span>
        </div>
      </footer>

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
