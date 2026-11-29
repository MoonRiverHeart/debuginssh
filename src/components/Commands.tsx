import { useMemo, useState } from 'react'
import {
  Folder,
  FolderPlus,
  History,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  SquareTerminal,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import type { CommandTemplate } from '../types'
import { EmptyState, Toggle } from './ui'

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
  const [mode, setMode] = useState<'all' | 'favorites'>('all')

  const folders = useMemo(() => {
    const map = new Map<string, number>()
    commands.forEach((c) => map.set(c.folder, (map.get(c.folder) ?? 0) + 1))
    return [
      { id: 'all', name: '全部命令', count: commands.length },
      ...Array.from(map.entries()).map(([name, count]) => ({ id: name, name, count })),
    ]
  }, [commands])

  const favoriteCount = commands.filter((c) => c.favorite).length

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return commands.filter((c) => {
      const inFolder = folder === 'all' || c.folder === folder
      const inMode = mode === 'all' || c.favorite
      const hit =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.command.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
      return inFolder && inMode && hit
    })
  }, [commands, folder, mode, query])

  const activeFilters = (folder !== 'all' ? 1 : 0) + (mode !== 'all' ? 1 : 0) + (query.trim() ? 1 : 0)
  const currentFolder = folders.find((f) => f.id === folder)?.name ?? '全部命令'

  function clearFilters() {
    setQuery('')
    setFolder('all')
    setMode('all')
  }

  return (
    <div className="page connections-page tools-page">
      <header className="page-header conn-header">
        <div className="page-heading">
          <span className="page-heading-icon">
            <SquareTerminal size={31} strokeWidth={1.6} />
          </span>
          <div>
            <h1>命令管理器</h1>
            <p className="page-heading-sub">保存常用命令，双击卡片直接发送到当前终端。</p>
          </div>
        </div>
        <div className="conn-header-actions">
          <label className="search-field conn-search">
            <Search size={17} strokeWidth={1.8} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索名称、命令或说明..."
              aria-label="筛选命令"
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
            title="新建分类"
            aria-label="新建分类"
            onClick={() => onToast('新建命令分类：演示版已内置 4 个分类')}
          >
            <FolderPlus size={16} />
          </button>
          <button
            type="button"
            className="icon-btn conn-tool"
            title="从历史生成"
            aria-label="从历史生成"
            onClick={() => onToast('已导入 0 条命令（演示）')}
          >
            <History size={16} />
          </button>
          <button type="button" className="btn btn-primary conn-new" onClick={onNew}>
            <Plus size={16} />
            新建命令
          </button>
        </div>
      </header>

      <section className="conn-toolbar" aria-label="命令过滤器">
        <div className="conn-group-row" role="group" aria-label="按分类筛选">
          {folders.map((g) => (
            <button
              type="button"
              key={g.id}
              className={`conn-chip ${folder === g.id ? 'active' : ''}`}
              onClick={() => setFolder(g.id)}
            >
              {g.name}
              <span className="conn-chip-count">{g.count}</span>
            </button>
          ))}
        </div>

        <div className="conn-tool-row">
          <div className="conn-seg" role="group" aria-label="按收藏筛选">
            <button type="button" className={mode === 'all' ? 'active' : ''} onClick={() => setMode('all')}>
              全部
            </button>
            <button
              type="button"
              className={mode === 'favorites' ? 'active' : ''}
              onClick={() => setMode('favorites')}
            >
              收藏 {favoriteCount}
            </button>
          </div>

          <span className="conn-result">
            {activeFilters > 0 ? (
              <>
                显示 <b>{filtered.length}</b> / {commands.length} 条命令
                <button type="button" className="conn-clear" onClick={clearFilters}>
                  <RotateCcw size={12} /> 清除筛选
                </button>
              </>
            ) : (
              <>
                共 <b>{commands.length}</b> 条命令 · {currentFolder}
              </>
            )}
          </span>
        </div>
      </section>

      <div className="conn-scroll">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<SquareTerminal size={24} />}
            title={query ? '没有匹配的命令' : '当前分类下还没有命令'}
            hint={query ? '试试更换关键词，或放宽分类与收藏筛选。' : '点击右上角的新建命令添加一条。'}
            action={
              <button type="button" className="btn btn-ghost" onClick={clearFilters}>
                <RotateCcw size={14} /> 清除全部筛选
              </button>
            }
          />
        ) : (
          <div className="conn-grid tools-grid">
            {filtered.map((c) => (
              <article
                key={c.id}
                className="conn-card tool-card"
                onDoubleClick={() => onSend(c)}
                aria-label={`${c.name}，${c.folder}`}
              >
                <div className="conn-card-top">
                  <span className="conn-avatar tool-avatar">
                    <SquareTerminal size={17} strokeWidth={1.8} />
                  </span>
                  <div className="conn-identity">
                    <div className="conn-name">
                      <span>{c.name}</span>
                      {c.favorite ? <Star size={12} className="conn-favorite" fill="currentColor" /> : null}
                    </div>
                    <div className="conn-group">
                      <Folder size={11} /> {c.folder}
                    </div>
                  </div>
                  <span className="tool-uses">{c.uses} 次</span>
                </div>

                <code className="tool-code" title={c.command}>
                  {c.command}
                </code>

                <p className="conn-note">{c.description}</p>

                <div className="conn-card-foot">
                  <button
                    type="button"
                    className="conn-connect"
                    onClick={() => onSend(c)}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    <Play size={13} fill="currentColor" />
                    发送
                  </button>
                  <div className="conn-card-actions" onDoubleClick={(e) => e.stopPropagation()}>
                    <button type="button" title="编辑" aria-label={`编辑 ${c.name}`} onClick={() => onEdit(c)}>
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      className="danger"
                      title="删除"
                      aria-label={`删除 ${c.name}`}
                      onClick={() => onDelete(c.id)}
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
            <b>{commands.length}</b> 个命令
          </span>
          <span>
            <b>{folders.length - 1}</b> 个分类
          </span>
          <span>{currentFolder}</span>
        </div>
      </footer>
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
