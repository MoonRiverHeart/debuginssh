import { useMemo, useState } from 'react'
import {
  Folder,
  FolderPlus,
  Pencil,
  Play,
  Plus,
  Search,
  SquareTerminal,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import type { CommandTemplate } from '../types'
import { EmptyState, SearchField, Toggle } from './ui'

export function Commands({
  commands,
  onNew,
  onEdit,
  onDelete,
  onSend,
  onToast,
}: {
  commands: CommandTemplate[]
  onNew: () => void
  onEdit: (c: CommandTemplate) => void
  onDelete: (id: string) => void
  onSend: (c: CommandTemplate) => void
  onToast: (text: string) => void
}) {
  const [query, setQuery] = useState('')
  const [folder, setFolder] = useState('all')
  const [fabOpen, setFabOpen] = useState(false)
  const folders = useMemo(() => {
    const map = new Map<string, number>()
    commands.forEach((c) => map.set(c.folder, (map.get(c.folder) ?? 0) + 1))
    return [
      { id: 'all', name: '全部命令', count: commands.length },
      ...Array.from(map.entries()).map(([name, count]) => ({ id: name, name, count })),
    ]
  }, [commands])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return commands.filter((c) => {
      const inFolder = folder === 'all' || c.folder === folder
      const hit =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.command.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
      return inFolder && hit
    })
  }, [commands, folder, query])

  return (
    <div className="page" style={{ position: 'relative' }}>
      <header className="page-header">
        <div className="page-heading">
          <span className="page-heading-icon">
            <SquareTerminal size={31} strokeWidth={1.6} />
          </span>
          <div>
            <h1>命令管理器</h1>
          </div>
        </div>
        <SearchField value={query} onChange={setQuery} placeholder="筛选命令..." shortcut="⌘K" />
      </header>

      <div className="split-card">
        <aside className="group-panel">
          {folders.map((g) => (
            <button
              type="button"
              key={g.id}
              className={`group-item ${folder === g.id ? 'active' : ''}`}
              onClick={() => setFolder(g.id)}
            >
              <Folder size={18} strokeWidth={1.7} />
              {g.name}
              <span className="group-count">{g.count}</span>
            </button>
          ))}
          <button
            type="button"
            className="group-item"
            style={{ color: 'var(--text-3)', marginTop: 4 }}
            onClick={() => onToast('新建命令分类：演示版已内置 4 个分类')}
          >
            <FolderPlus size={18} strokeWidth={1.7} />
            新建分类
          </button>
        </aside>

        <section className="table-panel">
          {filtered.length === 0 ? (
            <EmptyState
              icon={<SquareTerminal size={24} />}
              title={query ? '没有匹配的命令' : '当前分类下还没有命令'}
              hint={query ? '试试更换关键词' : '点击右下角的 + 新建快捷命令'}
            />
          ) : (
            <table className="data-table">
              <colgroup>
                <col style={{ width: '22%' }} />
                <col style={{ width: '37%' }} />
                <col style={{ width: '19%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '12%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>名称</th>
                  <th>命令内容</th>
                  <th>说明</th>
                  <th>使用</th>
                  <th style={{ textAlign: 'right' }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((c) => (
                  <tr key={c.id} onDoubleClick={() => onSend(c)}>
                    <td className="cell-name">
                      <div className="name-row">
                        {c.favorite ? <Star size={13} fill="var(--warning)" color="var(--warning)" /> : null}
                        <span className="name-text">{c.name}</span>
                      </div>
                      <div className="name-meta">{c.folder}</div>
                    </td>
                    <td>
                      <code className="command-code" title={c.command}>
                        {c.command}
                      </code>
                    </td>
                    <td style={{ color: 'var(--text-3)' }}>{c.description}</td>
                    <td style={{ color: 'var(--text-3)' }}>{c.uses} 次</td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="row-action" title="发送到终端" aria-label={`发送 ${c.name}`} onClick={() => onSend(c)}>
                          <Play size={14} />
                        </button>
                        <button type="button" className="row-action" title="编辑" aria-label={`编辑 ${c.name}`} onClick={() => onEdit(c)}>
                          <Pencil size={14} />
                        </button>
                        <button type="button" className="row-action danger" title="删除" aria-label={`删除 ${c.name}`} onClick={() => onDelete(c.id)}>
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
            <b>{commands.length}</b> 个命令
          </span>
          <span>
            <b>{folders.length - 1}</b> 个分类
          </span>
          <span>{folder === 'all' ? '全部命令' : folder}</span>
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
            <Plus size={15} /> 新建命令
          </button>
          <button type="button" onClick={() => { setFabOpen(false); onToast('新建命令分类：演示版已内置 4 个分类') }}>
            <FolderPlus size={15} /> 新建分类
          </button>
          <button type="button" onClick={() => { setFabOpen(false); onToast('已导入 0 条命令（演示）') }}>
            <Search size={15} /> 从历史生成
          </button>
        </div>
      ) : null}
    </div>
  )
}

export function CommandDialog({
  initial,
  folders,
  onSave,
  onClose,
}: {
  initial: CommandTemplate | null
  folders: string[]
  onSave: (c: CommandTemplate) => void
  onClose: () => void
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [command, setCommand] = useState(initial?.command ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [folder, setFolder] = useState(initial?.folder ?? folders[0] ?? '部署发布')
  const [favorite, setFavorite] = useState(initial?.favorite ?? false)

  function save() {
    if (!command.trim()) return
    onSave({
      id: initial?.id ?? `cmd-${Date.now()}`,
      name: name.trim() || command.trim().split(/\s+/).slice(0, 3).join(' '),
      command: command.trim(),
      description: description.trim() || '快捷键命令',
      folder,
      favorite,
      uses: initial?.uses ?? 0,
    })
  }

  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dialog" style={{ width: 'min(640px, 94vw)', height: 'auto', maxHeight: '88vh' }} role="dialog" aria-label="快捷命令">
        <div className="dialog-header">
          <div className="dialog-logo">
            <SquareTerminal size={17} />
          </div>
          <div>
            <div className="dialog-title">{initial ? '编辑快捷命令' : '新建快捷命令'}</div>
            <div className="dialog-title-sub">命令会按当前会话保存到命令历史</div>
          </div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>
        <div className="dialog-content" style={{ padding: '22px 24px' }}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="cmd-name">名称</label>
              <input id="cmd-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：发布最新构建" />
            </div>
            <div className="field">
              <label htmlFor="cmd-folder">分类</label>
              <select id="cmd-folder" value={folder} onChange={(e) => setFolder(e.target.value)}>
                {folders.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="field" style={{ marginTop: 15 }}>
            <label htmlFor="cmd-body">命令内容</label>
            <textarea
              id="cmd-body"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="git pull --ff-only && npm ci && npm run build"
              style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, height: 96 }}
              spellCheck={false}
            />
          </div>
          <div className="field" style={{ marginTop: 15 }}>
            <label htmlFor="cmd-desc">说明</label>
            <input id="cmd-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="这条命令做什么、什么时候用" />
          </div>
          <div className="switch-row">
            <Toggle on={favorite} onChange={setFavorite} label="收藏" />
            <div>
              <div className="switch-label">收藏到快捷栏</div>
              <div className="switch-desc">收藏后显示在终端底部的快捷命令中。</div>
            </div>
          </div>
        </div>
        <div className="dialog-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={!command.trim()}>
            保存
          </button>
        </div>
      </div>
    </div>
  )
}
