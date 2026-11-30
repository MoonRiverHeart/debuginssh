import { useMemo, useState } from 'react'
import {
  Folder,
  FolderPlus,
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
import type { CommandFolder, CommandTemplate } from '../types'
import { commandFolderName } from '../data'
import {
  commandEntityOrder,
  commandTemplateParameterCount,
  COMMAND_FOLDER_ID_PREFIX,
  COMMAND_TEMPLATE_APPEND_CR_DEFAULT,
  COMMAND_TEMPLATE_ID_PREFIX,
  COMMAND_ROOT_PARENT_ID,
  renderCommandTemplate,
} from '../mechanics'
import { EmptyState, Toggle } from './ui'

export function Commands({
  commands,
  folders,
  onNew,
  onEdit,
  onDelete,
  onCreateFolder,
  onDeleteFolder,
  onSend,
  onToast,
}: {
  commands: CommandTemplate[]
  folders: CommandFolder[]
  onNew: () => void
  onEdit: (c: CommandTemplate) => void
  onDelete: (id: string) => void
  onCreateFolder: (folder: CommandFolder) => void
  onDeleteFolder: (id: string) => void
  onSend: (c: CommandTemplate, rendered?: string) => void
  onToast: (text: string) => void
}) {
  const [query, setQuery] = useState('')
  const [folderId, setFolderId] = useState('all')
  const [mode, setMode] = useState<'all' | 'favorites'>('all')
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const [deletingFolder, setDeletingFolder] = useState<CommandFolder | null>(null)
  const [paramsFor, setParamsFor] = useState<CommandTemplate | null>(null)

  const foldersSorted = useMemo(() => [...folders].sort((a, b) => a.order - b.order), [folders])
  const perFolder = useMemo(() => {
    const map = new Map<string, number>()
    commands.forEach((c) => map.set(c.parentId, (map.get(c.parentId) ?? 0) + 1))
    return map
  }, [commands])

  const favoriteCount = commands.filter((c) => c.favorite).length
  const currentFolder = folderId === 'all' ? null : folders.find((f) => f.id === folderId) ?? null

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return commands.filter((c) => {
      const inFolder = folderId === 'all' || c.parentId === folderId
      const inMode = mode === 'all' || c.favorite
      const hit =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.command.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
      return inFolder && inMode && hit
    })
  }, [commands, folderId, mode, query])

  const activeFilters = (folderId !== 'all' ? 1 : 0) + (mode !== 'all' ? 1 : 0) + (query.trim() ? 1 : 0)
  const currentFolderName = currentFolder?.name ?? '全部命令'

  function clearFilters() {
    setQuery('')
    setFolderId('all')
    setMode('all')
  }

  function send(command: CommandTemplate) {
    if (commandTemplateParameterCount(command.command) > 0) {
      setParamsFor(command)
      return
    }
    onSend(command)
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
            <p className="page-heading-sub">
              保存常用命令，支持 <code className="inline-code">[p#1]</code> 占位符；双击卡片直接发送到当前终端。
            </p>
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
          <button type="button" className="btn btn-ghost conn-new" onClick={() => setNewFolderOpen(true)}>
            <FolderPlus size={16} />
            新建分类
          </button>
          <button type="button" className="btn btn-primary conn-new" onClick={onNew}>
            <Plus size={16} />
            新建命令
          </button>
        </div>
      </header>

      <section className="conn-toolbar" aria-label="命令过滤器">
        <div className="conn-group-row" role="group" aria-label="按分类筛选">
          <button
            type="button"
            className={`conn-chip ${folderId === 'all' ? 'active' : ''}`}
            onClick={() => setFolderId('all')}
          >
            全部命令
            <span className="conn-chip-count">{commands.length}</span>
          </button>
          {foldersSorted.map((folder) => (
            <button
              type="button"
              key={folder.id}
              className={`conn-chip ${folderId === folder.id ? 'active' : ''}`}
              onClick={() => setFolderId(folder.id)}
            >
              {folder.name}
              <span className="conn-chip-count">{perFolder.get(folder.id) ?? 0}</span>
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

          {currentFolder ? (
            <button
              type="button"
              className="conn-clear"
              onClick={() => setDeletingFolder(currentFolder)}
              aria-label={`删除分类 ${currentFolder.name}`}
            >
              <Trash2 size={12} /> 删除分类
            </button>
          ) : null}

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
                共 <b>{commands.length}</b> 条命令 · {currentFolderName}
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
            {filtered.map((c) => {
              const params = commandTemplateParameterCount(c.command)
              return (
                <article
                  key={c.id}
                  className="conn-card tool-card"
                  onDoubleClick={() => send(c)}
                  aria-label={`${c.name}，${commandFolderName(folders, c.parentId)}`}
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
                        <Folder size={11} /> {commandFolderName(folders, c.parentId)}
                      </div>
                    </div>
                    <span className="tool-uses">{c.uses} 次</span>
                  </div>

                  <code className="tool-code" title={c.command}>
                    {c.command}
                  </code>

                  <p className="conn-note">{c.description}</p>

                  {params > 0 ? (
                    <div className="cmd-param-hint">
                      需要 {params} 个参数 · 点击发送时填写
                    </div>
                  ) : null}

                  <div className="conn-card-foot">
                    <button
                      type="button"
                      className="conn-connect"
                      onClick={() => send(c)}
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
              )
            })}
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
            <b>{folders.length}</b> 个分类
          </span>
          <span>{currentFolderName}</span>
        </div>
      </footer>

      {newFolderOpen ? (
        <FolderDialog
          existing={folders}
          onSave={(folder) => {
            onCreateFolder(folder)
            setNewFolderOpen(false)
          }}
          onClose={() => setNewFolderOpen(false)}
        />
      ) : null}

      {deletingFolder ? (
        <DeleteFolderDialog
          folder={deletingFolder}
          count={perFolder.get(deletingFolder.id) ?? 0}
          parentName={
            deletingFolder.parentId
              ? commandFolderName(folders, deletingFolder.parentId)
              : '未分类'
          }
          onConfirm={() => {
            onDeleteFolder(deletingFolder.id)
            if (folderId === deletingFolder.id) setFolderId('all')
            setDeletingFolder(null)
          }}
          onClose={() => setDeletingFolder(null)}
        />
      ) : null}

      {paramsFor ? (
        <CommandParamsDialog
          command={paramsFor}
          onSend={(rendered) => {
            onSend(paramsFor, rendered)
            setParamsFor(null)
          }}
          onClose={() => setParamsFor(null)}
        />
      ) : null}
    </div>
  )
}

function FolderDialog({
  existing,
  onSave,
  onClose,
}: {
  existing: CommandFolder[]
  onSave: (folder: CommandFolder) => void
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const trimmed = name.trim()
  const duplicate = existing.some((folder) => folder.name === trimmed)

  function save() {
    if (!trimmed || duplicate) return
    onSave({
      id: `${COMMAND_FOLDER_ID_PREFIX}${Date.now()}`,
      name: trimmed,
      parentId: COMMAND_ROOT_PARENT_ID,
      order: commandEntityOrder(),
    })
  }

  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dialog" style={{ width: 'min(480px, 94vw)', height: 'auto' }} role="dialog" aria-label="新建分类">
        <div className="dialog-header">
          <div className="dialog-logo"><FolderPlus size={17} /></div>
          <div>
            <div className="dialog-title">新建分类</div>
            <div className="dialog-title-sub">分类保存到 command-folders.json 的同一模型</div>
          </div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>
        <div className="dialog-content" style={{ padding: '22px 24px' }}>
          <div className="field">
            <label htmlFor="cmd-folder-name">分类名称</label>
            <input
              id="cmd-folder-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：生产环境"
              autoFocus
            />
          </div>
          {duplicate ? <p className="field-hint warning">已有同名分类。</p> : null}
        </div>
        <div className="dialog-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>取消</button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={!trimmed || duplicate}>
            创建
          </button>
        </div>
      </div>
    </div>
  )
}

function DeleteFolderDialog({
  folder,
  count,
  parentName,
  onConfirm,
  onClose,
}: {
  folder: CommandFolder
  count: number
  parentName: string
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dialog" style={{ width: 'min(520px, 94vw)', height: 'auto' }} role="dialog" aria-label="删除分类">
        <div className="dialog-header">
          <div className="dialog-logo"><Trash2 size={17} /></div>
          <div>
            <div className="dialog-title">删除分类「{folder.name}」</div>
            <div className="dialog-title-sub">原版会把其中的命令和子分类移到上一级</div>
          </div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>
        <div className="dialog-content" style={{ padding: '22px 24px' }}>
          <p className="field-hint">
            这里的 {count} 条命令会移动到「{parentName}」，不会被删除。分类本身随后消失。
          </p>
        </div>
        <div className="dialog-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>取消</button>
          <button type="button" className="btn btn-danger" onClick={onConfirm}>删除分类</button>
        </div>
      </div>
    </div>
  )
}

export function CommandParamsDialog({
  command,
  onSend,
  onClose,
}: {
  command: CommandTemplate
  onSend: (rendered: string) => void
  onClose: () => void
}) {
  const count = commandTemplateParameterCount(command.command)
  const [values, setValues] = useState<string[]>(() => Array.from({ length: count }, () => ''))
  const rendered = renderCommandTemplate(command.command, values)

  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dialog" style={{ width: 'min(620px, 94vw)', height: 'auto', maxHeight: '88vh' }} role="dialog" aria-label="填写命令参数">
        <div className="dialog-header">
          <div className="dialog-logo"><SquareTerminal size={17} /></div>
          <div>
            <div className="dialog-title">{command.name}</div>
            <div className="dialog-title-sub">
              {count === 1
                ? '占位符 [p#1] 是 1 基的；超出范围或无效的占位符会原样保留。'
                : `占位符是 1 基的 [p#1]…[p#${count}]；超出范围或无效的占位符会原样保留。`}
            </div>
          </div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>
        <div className="dialog-content" style={{ padding: '22px 24px', overflowY: 'auto' }}>
          <div className="form-grid">
            {values.map((value, index) => (
              <div className="field" key={index}>
                <label htmlFor={`cmd-param-${index}`}>参数 {index + 1}（[p#{index + 1}]）</label>
                <input
                  id={`cmd-param-${index}`}
                  value={value}
                  onChange={(e) =>
                    setValues((prev) => prev.map((item, i) => (i === index ? e.target.value : item)))
                  }
                  placeholder={`替换 [p#${index + 1}]`}
                  autoFocus={index === 0}
                  spellCheck={false}
                />
              </div>
            ))}
          </div>
          <div className="field" style={{ marginTop: 16 }}>
            <label>实际发送</label>
            <code className="cmd-preview">{rendered}</code>
          </div>
        </div>
        <div className="dialog-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>取消</button>
          <button type="button" className="btn btn-primary" onClick={() => onSend(rendered)}>
            <Play size={14} /> 发送到终端
          </button>
        </div>
      </div>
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
  folders: CommandFolder[]
  onSave: (c: CommandTemplate) => void
  onClose: () => void
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [command, setCommand] = useState(initial?.command ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [parentId, setParentId] = useState(initial?.parentId ?? COMMAND_ROOT_PARENT_ID)
  const [favorite, setFavorite] = useState(initial?.favorite ?? false)
  const [appendCarriageReturn, setAppendCarriageReturn] = useState(
    initial?.appendCarriageReturn ?? COMMAND_TEMPLATE_APPEND_CR_DEFAULT,
  )
  const foldersSorted = useMemo(() => [...folders].sort((a, b) => a.order - b.order), [folders])

  function save() {
    if (!command.trim()) return
    onSave({
      id: initial?.id ?? `${COMMAND_TEMPLATE_ID_PREFIX}${Date.now()}`,
      name: name.trim() || command.trim().split(/\s+/).slice(0, 3).join(' '),
      command: command.trim(),
      description: description.trim() || '快捷键命令',
      parentId,
      order: initial?.order ?? commandEntityOrder(),
      appendCarriageReturn,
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
        <div className="dialog-content" style={{ padding: '22px 24px', overflowY: 'auto' }}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="cmd-name">名称</label>
              <input id="cmd-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：发布最新构建" />
            </div>
            <div className="field">
              <label htmlFor="cmd-folder">分类</label>
              <select id="cmd-folder" value={parentId} onChange={(e) => setParentId(e.target.value)}>
                <option value={COMMAND_ROOT_PARENT_ID}>未分类</option>
                {foldersSorted.map((folder) => (
                  <option key={folder.id} value={folder.id}>{folder.name}</option>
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
              placeholder="例如：ss -lntp | grep &quot;:[p#1]&quot;"
              style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, height: 96 }}
              spellCheck={false}
            />
            <p className="field-hint">
              用 [p#1]、[p#2]… 表示参数，发送前会弹窗填写；方括号里的编号从 1 开始。
            </p>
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
          <div className="switch-row">
            <Toggle on={appendCarriageReturn} onChange={setAppendCarriageReturn} label="追加回车" />
            <div>
              <div className="switch-label">追加回车</div>
              <div className="switch-desc">
                原版默认开启：执行后发送回车。本网页版只填入输入框，字段会随命令保存。
              </div>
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
