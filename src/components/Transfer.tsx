import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  Download,
  File as FileIcon,
  FileArchive,
  FileText,
  Folder,
  FolderPlus,
  Link2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react'
import type { Connection, FileEntry, TransferTask } from '../types'
import { LOCAL_FILES, REMOTE_FILES, TRANSFER_TASKS } from '../data'
import { retainTransferHistory, TRANSFER_HISTORY_LIMIT } from '../mechanics'
import { FilterMode } from './ui'

type PaneSource = 'local' | string

function matchName(name: string, query: string, mode: 'text' | 'glob' | 'regex') {
  if (!query) return true
  try {
    if (mode === 'text') return name.toLowerCase().includes(query.toLowerCase())
    if (mode === 'glob') {
      const re = new RegExp(
        '^' + query.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$',
        'i',
      )
      return re.test(name)
    }
    return new RegExp(query, 'i').test(name)
  } catch {
    return false
  }
}

const TREE: Record<string, FileEntry[]> = {
  '~/projects/app': LOCAL_FILES,
  '~/projects/app/logs': [
    { name: 'app-2026-11-29.log', kind: 'file', size: '18.4 MB', modified: '11-29 14:31', permission: '-rw-r--r--', owner: 'deploy' },
    { name: 'app-2026-11-28.log', kind: 'file', size: '44.1 MB', modified: '11-28 23:59', permission: '-rw-r--r--', owner: 'deploy' },
    { name: 'error.log', kind: 'file', size: '2.8 MB', modified: '11-29 14:30', permission: '-rw-r--r--', owner: 'deploy' },
    { name: 'access.log', kind: 'file', size: '126 MB', modified: '11-29 14:31', permission: '-rw-r--r--', owner: 'deploy' },
    { name: 'archive', kind: 'dir', size: '—', modified: '11-01 00:00', permission: 'drwxr-xr-x', owner: 'deploy' },
  ],
  '~/projects/app/config': [
    { name: 'nginx', kind: 'dir', size: '—', modified: '11-27 11:04', permission: 'drwxr-xr-x', owner: 'deploy' },
    { name: 'app.env', kind: 'file', size: '1.2 KB', modified: '11-29 08:15', permission: '-rw-------', owner: 'deploy' },
    { name: 'logging.yaml', kind: 'file', size: '2.4 KB', modified: '11-25 19:48', permission: '-rw-r--r--', owner: 'deploy' },
  ],
  '~/projects/app/deploy': [
    { name: 'release.sh', kind: 'file', size: '3.1 KB', modified: '11-27 11:02', permission: '-rwxr-xr-x', owner: 'deploy' },
    { name: 'rollback.sh', kind: 'file', size: '1.8 KB', modified: '11-20 16:31', permission: '-rwxr-xr-x', owner: 'deploy' },
    { name: 'healthcheck.sh', kind: 'file', size: '812 B', modified: '11-20 16:31', permission: '-rwxr-xr-x', owner: 'deploy' },
  ],
  '/var/www/app': REMOTE_FILES,
  '/var/www/app/logs': [
    { name: 'app.log', kind: 'file', size: '18.4 MB', modified: '11-29 14:31', permission: '-rw-r--r--', owner: 'deploy' },
    { name: 'error.log', kind: 'file', size: '2.8 MB', modified: '11-29 14:30', permission: '-rw-r--r--', owner: 'deploy' },
    { name: 'access.log', kind: 'file', size: '126 MB', modified: '11-29 14:31', permission: '-rw-r--r--', owner: 'deploy' },
    { name: 'worker.log', kind: 'file', size: '6.1 MB', modified: '11-29 14:29', permission: '-rw-r--r--', owner: 'deploy' },
    { name: 'archive', kind: 'dir', size: '—', modified: '11-01 00:00', permission: 'drwxr-xr-x', owner: 'deploy' },
  ],
  '/var/www/app/releases': [
    { name: '20261129-1421', kind: 'dir', size: '—', modified: '11-29 14:21', permission: 'drwxr-xr-x', owner: 'deploy' },
    { name: '20261128-0932', kind: 'dir', size: '—', modified: '11-28 09:32', permission: 'drwxr-xr-x', owner: 'deploy' },
    { name: '20261127-2205', kind: 'dir', size: '—', modified: '11-27 22:05', permission: 'drwxr-xr-x', owner: 'deploy' },
    { name: '20261120-1611', kind: 'dir', size: '—', modified: '11-20 16:11', permission: 'drwxr-xr-x', owner: 'deploy' },
  ],
  '/var/www/app/shared': [
    { name: 'uploads', kind: 'dir', size: '—', modified: '11-29 12:08', permission: 'drwxr-xr-x', owner: 'deploy' },
    { name: 'storage', kind: 'dir', size: '—', modified: '11-29 03:00', permission: 'drwxr-xr-x', owner: 'deploy' },
    { name: 'config', kind: 'dir', size: '—', modified: '11-27 11:04', permission: 'drwxr-xr-x', owner: 'deploy' },
  ],
  '/var/www/app/public': [
    { name: 'assets', kind: 'dir', size: '—', modified: '11-29 14:21', permission: 'drwxr-xr-x', owner: 'deploy' },
    { name: 'index.html', kind: 'file', size: '1.1 KB', modified: '11-29 14:21', permission: '-rw-r--r--', owner: 'deploy' },
    { name: 'favicon.svg', kind: 'file', size: '2.4 KB', modified: '11-20 16:31', permission: '-rw-r--r--', owner: 'deploy' },
    { name: 'robots.txt', kind: 'file', size: '92 B', modified: '11-20 16:31', permission: '-rw-r--r--', owner: 'deploy' },
  ],
}

function filesFor(path: string) {
  if (TREE[path]) return TREE[path]
  return [
    { name: '..', kind: 'dir' as const, size: '—', modified: '', permission: 'drwxr-xr-x', owner: '' },
    { name: 'app.log', kind: 'file' as const, size: '18.4 MB', modified: '11-29 14:31', permission: '-rw-r--r--', owner: 'deploy' },
    { name: 'config.json', kind: 'file' as const, size: '4.2 KB', modified: '11-29 09:12', permission: '-rw-r--r--', owner: 'deploy' },
    { name: 'backup.tar.gz', kind: 'file' as const, size: '86.2 MB', modified: '11-29 03:00', permission: '-rw-r--r--', owner: 'deploy' },
  ]
}

function fileIcon(kind: FileEntry['kind'], name: string) {
  if (kind === 'dir')
    return (
      <Folder
        size={15}
        fill="rgba(22,135,232,.18)"
        color="var(--accent-2)"
        strokeWidth={1.7}
      />
    )
  if (kind === 'link') return <Link2 size={15} color="var(--info)" />
  if (/\.(tar\.gz|zip|gz|7z)$/i.test(name)) return <FileArchive size={15} color="var(--ftp)" />
  if (/\.(log|txt|md)$/i.test(name)) return <FileText size={15} color="var(--text-2)" />
  return <FileIcon size={15} color="var(--text-3)" />
}

export function TransferView({
  connections,
  onToast,
}: {
  connections: Connection[]
  onToast: (text: string) => void
}) {
  const remoteConns = connections.filter((c) => c.type === 'SSH/SFTP')
  const [leftSource, setLeftSource] = useState<PaneSource>('local')
  const [rightSource, setRightSource] = useState<PaneSource>(remoteConns[0]?.id ?? 'local')
  const [leftPath, setLeftPath] = useState('~/projects/app')
  const [rightPath, setRightPath] = useState('/var/www/app')
  const [localQuery, setLocalQuery] = useState('')
  const [remoteQuery, setRemoteQuery] = useState('')
  const [localMode, setLocalMode] = useState<'text' | 'glob' | 'regex'>('text')
  const [remoteMode, setRemoteMode] = useState<'text' | 'glob' | 'regex'>('text')
  const [localSel, setLocalSel] = useState<Set<string>>(new Set())
  const [remoteSel, setRemoteSel] = useState<Set<string>>(new Set())
  const [focus, setFocus] = useState<'left' | 'right'>('left')
  const [tasks, setTasks] = useState<TransferTask[]>(() => retainTransferHistory(TRANSFER_TASKS))
  const [conflict, setConflict] = useState('skip')

  useEffect(() => {
    const id = window.setInterval(() => {
      setTasks((prev) =>
        prev.map((t) =>
          t.status === 'running' && t.progress < 100
            ? { ...t, progress: Math.min(100, t.progress + 1), speed: t.speed, status: t.progress + 1 >= 100 ? 'done' : 'running' }
            : t,
        ),
      )
    }, 1400)
    return () => window.clearInterval(id)
  }, [])

  const leftFiles = useMemo(
    () => filesFor(leftPath).filter((f) => matchName(f.name, localQuery, localMode)),
    [leftPath, localMode, localQuery],
  )
  const rightFiles = useMemo(
    () => filesFor(rightPath).filter((f) => matchName(f.name, remoteQuery, remoteMode)),
    [rightPath, remoteMode, remoteQuery],
  )

  const leftLabel = leftSource === 'local' ? '本地' : connections.find((c) => c.id === leftSource)?.name ?? '本地'
  const rightLabel = rightSource === 'local' ? '本地' : connections.find((c) => c.id === rightSource)?.name ?? '远端'

  function openDir(side: 'left' | 'right', entry: FileEntry) {
    if (entry.kind !== 'dir') {
      if (entry.kind === 'file') onToast(`双击文件可预览 · ${entry.name}`)
      return
    }
    if (entry.name === '..') {
      const path = side === 'left' ? leftPath : rightPath
      const next = path.split('/').slice(0, -1).join('/') || '/'
      if (side === 'left') setLeftPath(next)
      else setRightPath(next)
      return
    }
    const base = side === 'left' ? leftPath : rightPath
    const next = `${base}/${entry.name}`.replace('//', '/')
    if (side === 'left') setLeftPath(next)
    else setRightPath(next)
  }

  function copySelection() {
    const fromLeft = focus === 'left'
    const sel = fromLeft ? localSel : remoteSel
    const names = (fromLeft ? leftFiles : rightFiles).filter((f) => sel.has(f.name))
    if (names.length === 0) {
      onToast('请先选择要复制的文件')
      return
    }
    const dir = fromLeft ? 'upload' : 'download'
    const task: TransferTask = {
      id: `t-${Date.now()}`,
      name: names.length === 1 ? names[0].name : `${names.length} 个文件`,
      direction: dir,
      size: names.length === 1 ? names[0].size : `${(names.length * 1.8).toFixed(1)} MB`,
      progress: 4,
      speed: '准备中',
      status: 'running',
    }
    setTasks((t) => retainTransferHistory([task, ...t]))
    onToast(`${fromLeft ? '已加入上传队列' : '已加入下载队列'} · ${names.length} 个文件`)
    if (fromLeft) setLocalSel(new Set())
    else setRemoteSel(new Set())
  }

  return (
    <div className="transfer-view">
      <div className="transfer-head">
        <div className="transfer-title">
          <h2>文件传输</h2>
          <p>服务器间复制通过本机中转。双击目录进入，勾选文件后点击复制；网页演示版不会写入真实文件。</p>
        </div>
        <div className="transfer-tools">
          <div style={{ position: 'relative' }}>
            <select className="select" value={conflict} onChange={(e) => setConflict(e.target.value)} aria-label="同名文件处理">
              <option value="skip">同名跳过</option>
              <option value="overwrite">同名覆盖</option>
              <option value="rename">自动重命名</option>
            </select>
            <ChevronDown size={13} style={selectChevron} />
          </div>
          <button type="button" className="btn btn-primary" style={{ height: 38 }} onClick={copySelection}>
            <ArrowRight size={15} />
            复制
          </button>
        </div>
      </div>

      <div className="panes">
        <FilePane
          side="left"
          label={leftLabel}
          path={leftPath}
          onPath={setLeftPath}
          source={leftSource}
          onSource={setLeftSource}
          local
          connections={connections}
          query={localQuery}
          onQuery={setLocalQuery}
          mode={localMode}
          onMode={setLocalMode}
          entries={leftFiles}
          selected={localSel}
          onSelected={setLocalSel}
          onFocus={() => setFocus('left')}
          focused={focus === 'left'}
          onOpen={(entry) => openDir('left', entry)}
          onToast={onToast}
          onRefresh={() => onToast('目录已刷新')}
        />
        <FilePane
          side="right"
          label={rightLabel}
          path={rightPath}
          onPath={setRightPath}
          source={rightSource}
          onSource={setRightSource}
          connections={connections}
          query={remoteQuery}
          onQuery={setRemoteQuery}
          mode={remoteMode}
          onMode={setRemoteMode}
          entries={rightFiles}
          selected={remoteSel}
          onSelected={setRemoteSel}
          onFocus={() => setFocus('right')}
          focused={focus === 'right'}
          onOpen={(entry) => openDir('right', entry)}
          onToast={onToast}
          onRefresh={() => onToast('远端目录已刷新')}
        />
      </div>

      <div className="transfer-tasks">
        <div className="tasks-head">
          <Download size={14} />
          传输任务
          <span className="count">
            {tasks.filter((t) => t.status === 'running').length} 个进行中 · {tasks.length} / {TRANSFER_HISTORY_LIMIT} 个任务
          </span>
          <button
            type="button"
            className="mini-btn"
            style={{ marginLeft: 'auto' }}
            aria-label="清空已完成"
            onClick={() => setTasks((t) => t.filter((x) => x.status !== 'done'))}
          >
            <X size={13} />
          </button>
        </div>
        <div className="tasks-list">
          {tasks.slice(0, 3).map((t) => (
            <div className="task" key={t.id}>
              <div className="task-top">
                {t.direction === 'upload' ? <Upload size={12} color="var(--accent-2)" /> : <Download size={12} color="var(--success)" />}
                <span className="task-name">{t.name}</span>
                <span style={{ color: t.status === 'done' ? 'var(--success)' : 'var(--text-3)', fontSize: 10 }}>
                  {t.status === 'done' ? '完成' : t.status === 'paused' ? '已暂停' : `${t.progress}%`}
                </span>
                {t.status === 'running' ? (
                  <button type="button" className="mini-btn" aria-label="暂停" onClick={() => setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, status: 'paused' } : x)))}>
                    <Pause size={11} />
                  </button>
                ) : t.status === 'paused' ? (
                  <button type="button" className="mini-btn" aria-label="继续" onClick={() => setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, status: 'running' } : x)))}>
                    <Play size={11} />
                  </button>
                ) : (
                  <Check size={11} color="var(--success)" />
                )}
              </div>
              <div className={`progress ${t.status === 'done' ? 'done' : t.status === 'paused' ? 'paused' : ''}`}>
                <i style={{ width: `${t.progress}%` }} />
              </div>
              <div className="task-sub">
                <span>{t.size}</span>
                <span>·</span>
                <span>{t.direction === 'upload' ? '上传' : '下载'}</span>
                <span>·</span>
                <span>{t.speed}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="transfer-hint">
        选中文件后复制到另一侧，也可以拖拽；双击目录进入，路径栏可直接输入。 · 请选择不同的来源和目标
      </div>
    </div>
  )
}

function FilePane({
  side,
  label,
  path,
  onPath,
  source,
  onSource,
  local = false,
  connections,
  query,
  onQuery,
  mode,
  onMode,
  entries,
  selected,
  onSelected,
  onFocus,
  focused,
  onOpen,
  onToast,
  onRefresh,
}: {
  side: 'left' | 'right'
  label: string
  path: string
  onPath: (p: string) => void
  source: PaneSource
  onSource: (s: PaneSource) => void
  local?: boolean
  connections: Connection[]
  query: string
  onQuery: (q: string) => void
  mode: 'text' | 'glob' | 'regex'
  onMode: (m: 'text' | 'glob' | 'regex') => void
  entries: FileEntry[]
  selected: Set<string>
  onSelected: (s: Set<string>) => void
  onFocus: () => void
  focused: boolean
  onOpen: (entry: FileEntry) => void
  onToast: (text: string) => void
  onRefresh: () => void
}) {
  return (
    <section
      className="pane"
      style={focused ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 1px var(--accent)' } : undefined}
      onMouseDown={onFocus}
    >
      <div className="pane-head">
        <span style={{ color: 'var(--text-3)', display: 'grid', placeItems: 'center' }}>
          {local ? <Folder size={16} /> : <Folder size={16} />}
        </span>
        <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
          <select
            className="select"
            value={source}
            onChange={(e) => onSource(e.target.value)}
            aria-label={`${side === 'left' ? '左侧' : '右侧'}连接`}
            style={{ width: '100%' }}
          >
            <option value="local">本地</option>
            {connections
              .filter((c) => c.type === 'SSH/SFTP')
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.host}
                </option>
              ))}
          </select>
          <ChevronDown size={13} style={selectChevron} />
        </div>
        <button type="button" className="icon-btn" title="刷新" aria-label="刷新" onClick={onRefresh}>
          <RefreshCw size={15} />
        </button>
        <button type="button" className="icon-btn" title="新建文件夹" aria-label="新建文件夹" onClick={() => onToast('新建文件夹（演示）')}>
          <FolderPlus size={15} />
        </button>
        {local ? (
          <button type="button" className="icon-btn" title="上传所选" aria-label="上传所选" onClick={() => onToast('勾选文件后点击顶部“复制”即可上传')}>
            <Upload size={15} />
          </button>
        ) : (
          <button type="button" className="icon-btn" title="下载所选" aria-label="下载所选" onClick={() => onToast('勾选文件后点击顶部“复制”即可下载')}>
            <Download size={15} />
          </button>
        )}
      </div>

      <div className="pane-path">
        <span className="path-label">路径</span>
        <input
          value={path}
          onChange={(e) => onPath(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          }}
          aria-label="当前路径"
          spellCheck={false}
        />
        <button type="button" className="mini-btn" aria-label="返回上一级" onClick={() => onPath(path.split('/').slice(0, -1).join('/') || '/')}>
          <ArrowLeft size={12} />
        </button>
      </div>

      <div className="pane-filter">
        <div className="filter-input">
          <Search size={13} />
          <input
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="筛选文件 (如: nginx)"
            aria-label="筛选文件"
          />
          {query ? (
            <button type="button" className="mini-btn" aria-label="清空筛选" onClick={() => onQuery('')}>
              <X size={12} />
            </button>
          ) : null}
        </div>
        <FilterMode mode={mode} onChange={onMode} />
      </div>

      <div className="file-table-wrap">
        <table className="file-table">
          <colgroup>
            <col style={{ width: 34 }} />
            <col style={{ width: '46%' }} />
            <col style={{ width: 80 }} />
            <col style={{ width: 62 }} />
            <col style={{ width: 98 }} />
          </colgroup>
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  aria-label="全选文件"
                  checked={entries.length > 0 && selected.size === entries.length}
                  onChange={(e) => onSelected(e.target.checked ? new Set(entries.map((f) => f.name)) : new Set())}
                />
              </th>
              <th>文件名</th>
              <th>大小</th>
              <th>类型</th>
              <th>修改时间</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((f) => (
              <tr
                key={f.name}
                className={selected.has(f.name) ? 'sel' : ''}
                onDoubleClick={() => onOpen(f)}
                onClick={() => {
                  onFocus()
                  const next = new Set(selected)
                  if (next.has(f.name)) next.delete(f.name)
                  else next.add(f.name)
                  onSelected(next)
                }}
              >
                <td>
                  <input
                    type="checkbox"
                    aria-label={`选择 ${f.name}`}
                    checked={selected.has(f.name)}
                    onChange={(e) => {
                      const next = new Set(selected)
                      if (e.target.checked) next.add(f.name)
                      else next.delete(f.name)
                      onSelected(next)
                    }}
                    onClick={(e) => e.stopPropagation()}
                  />
                </td>
                <td>
                  <span className="file-name">
                    {fileIcon(f.kind, f.name)}
                    <span>{f.name}</span>
                  </span>
                </td>
                <td style={{ color: 'var(--text-3)' }}>{f.size}</td>
                <td style={{ color: 'var(--text-3)' }}>
                  {f.kind === 'dir' ? '文件夹' : f.kind === 'link' ? '链接' : '文件'}
                </td>
                <td style={{ color: 'var(--text-3)' }}>{f.modified}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {entries.length === 0 ? (
          <div className="empty-state" style={{ minHeight: 160 }}>
            <Search size={20} />
            <div>没有匹配的文件</div>
          </div>
        ) : null}
      </div>

      <div className="pane-foot">
        <span>
          {selected.size}/{entries.length}
        </span>
        <span>·</span>
        <span>{path}</span>
      </div>
    </section>
  )
}

const selectChevron: CSSProperties = {
  position: 'absolute',
  right: 10,
  top: '50%',
  transform: 'translateY(-50%)',
  pointerEvents: 'none',
  color: 'var(--text-3)',
}
