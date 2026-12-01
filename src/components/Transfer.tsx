import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Download,
  File as FileIcon,
  FileArchive,
  FileText,
  Folder,
  FolderPlus,
  GitBranch,
  GitCommit,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react'
import type { AuthInput, FileItem } from '../api'
import { backend, canConnect, errorText } from '../api'
import { prettyPath } from '../term'
import type { Connection, FileEntry, TransferTask } from '../types'
import { resolveConnectionPort } from '../features'
import { gitStatusCommand, parseGitStatus, type GitStatus } from '../git'
import {
  formatFileSize,
  isTransientTransferError,
  joinRemotePath,
  parentRemotePath,
  retainTransferHistory,
  TRANSFER_HISTORY_LIMIT,
  TRANSFER_RETRY_LIMIT,
  transferRetryDelayMs,
} from '../mechanics'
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

function formatSize(bytes: number, kind: FileEntry['kind']): string {
  if (kind === 'dir') return '—'
  return formatFileSize(bytes)
}

function formatTime(ms: number): string {
  if (!ms) return '—'
  const date = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function toEntry(item: FileItem): FileEntry {
  return {
    name: item.name,
    kind: item.kind,
    size: formatSize(item.size, item.kind),
    modified: formatTime(item.modified_ms),
    permission: item.permission,
    owner: item.owner,
    path: item.path,
  }
}

function joinPath(base: string, name: string): string {
  const separator = base.includes('\\') && !base.includes('/') ? '\\' : '/'
  return `${base.replace(/[\\/]+$/, '')}${separator}${name}`
}

function parentPath(path: string): string {
  const separator = path.includes('\\') && !path.includes('/') ? '\\' : '/'
  const trimmed = path.replace(/[\\/]+$/, '')
  const index = trimmed.lastIndexOf(separator)
  if (index <= 0) return separator
  const parent = trimmed.slice(0, index)
  return /^[A-Za-z]:$/.test(parent) ? `${parent}${separator}` : parent
}

function uniqueName(path: string, existing: FileEntry[]): string {
  const separatorIndex = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  const dir = path.slice(0, separatorIndex + 1)
  const file = path.slice(separatorIndex + 1)
  const dot = file.lastIndexOf('.')
  const stem = dot > 0 ? file.slice(0, dot) : file
  const ext = dot > 0 ? file.slice(dot) : ''
  let index = 1
  let candidate = file
  while (existing.some((entry) => entry.name === candidate)) {
    candidate = `${stem}-${index}${ext}`
    index += 1
  }
  return `${dir}${candidate}`
}

function fileIcon(kind: FileEntry['kind'], name: string) {
  if (kind === 'dir')
    return (
      <Folder size={15} fill="rgba(22,135,232,.18)" color="var(--accent-2)" strokeWidth={1.7} />
    )
  if (kind === 'link') return <Link2 size={15} color="var(--info)" />
  if (/\.(tar\.gz|zip|gz|7z)$/i.test(name)) return <FileArchive size={15} color="var(--ftp)" />
  if (/\.(log|txt|md)$/i.test(name)) return <FileText size={15} color="var(--text-2)" />
  return <FileIcon size={15} color="var(--text-3)" />
}

export function TransferView({
  connections,
  onToast,
  requestAuth,
}: {
  connections: Connection[]
  onToast: (text: string) => void
  requestAuth: (connection: Connection) => Promise<AuthInput | null>
}) {
  const remoteConns = useMemo(
    () => connections.filter((c) => c.type === 'SSH/SFTP'),
    [connections],
  )
  const [leftPath, setLeftPath] = useState('~')
  const [rightPath, setRightPath] = useState('~')
  const [leftEntries, setLeftEntries] = useState<FileEntry[]>([])
  const [rightEntries, setRightEntries] = useState<FileEntry[]>([])
  const [rightSource, setRightSource] = useState<string>('local')
  const [localQuery, setLocalQuery] = useState('')
  const [remoteQuery, setRemoteQuery] = useState('')
  const [localMode, setLocalMode] = useState<'text' | 'glob' | 'regex'>('text')
  const [remoteMode, setRemoteMode] = useState<'text' | 'glob' | 'regex'>('text')
  const [localSel, setLocalSel] = useState<Set<string>>(new Set())
  const [remoteSel, setRemoteSel] = useState<Set<string>>(new Set())
  const [focus, setFocus] = useState<'left' | 'right'>('left')
  const [tasks, setTasks] = useState<TransferTask[]>([])
  const [conflict, setConflict] = useState('skip')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sessions = useRef<Record<string, string>>({})

  const connectedTo = rightSource === 'local' ? null : connections.find((c) => c.id === rightSource) ?? null
  const [leftGit, setLeftGit] = useState<GitStatus | null>(null)
  const [rightGit, setRightGit] = useState<GitStatus | null>(null)
  const [gitRefresh, setGitRefresh] = useState(0)
  const gitSeq = useRef({ left: 0, right: 0 })

  const leftFiles = useMemo(
    () => leftEntries.filter((f) => matchName(f.name, localQuery, localMode)),
    [leftEntries, localMode, localQuery],
  )
  const rightFiles = useMemo(
    () => rightEntries.filter((f) => matchName(f.name, remoteQuery, remoteMode)),
    [rightEntries, remoteMode, remoteQuery],
  )

  const loadLocal = useCallback(async (path: string) => {
    if (!canConnect()) {
      setError('网页版需要先启动本地连接服务：点顶部的「启动本地服务」。')
      return
    }
    try {
      const listing = await backend.listLocal(path)
      setLeftPath(prettyPath(listing.path))
      setLeftEntries(listing.entries.map(toEntry))
      setError('')
    } catch (err) {
      setError(errorText(err))
    }
  }, [])

  const ensureRemote = useCallback(
    async (connection: Connection): Promise<string | null> => {
      const existing = sessions.current[connection.id]
      if (existing) return existing
      const auth = await requestAuth(connection)
      if (!auth) return null
      const sessionId = `transfer-${connection.id}`
      await backend.connect({
        id: sessionId,
        host: connection.host,
        port: resolveConnectionPort(connection.type, connection.port),
        username: connection.username,
        auth,
      })
      sessions.current[connection.id] = sessionId
      return sessionId
    },
    [requestAuth],
  )

  /* Issue #34: one read-only git command per pane path; a non-repository (or
     a host without git) simply leaves the bar hidden. */
  const loadGit = useCallback(
    async (side: 'left' | 'right', path: string) => {
      const set = side === 'left' ? setLeftGit : setRightGit
      if (!canConnect() || !path || path === '~') {
        set(null)
        return
      }
      const seq = (gitSeq.current[side] += 1)
      try {
        let output = ''
        if (side === 'left') {
          output = (await backend.localExec(gitStatusCommand(path))).stdout
        } else {
          if (!connectedTo) return
          const sessionId = await ensureRemote(connectedTo)
          if (!sessionId) return
          output = (await backend.exec(sessionId, gitStatusCommand(path))).stdout
        }
        if (seq !== gitSeq.current[side]) return
        set(parseGitStatus(output))
      } catch {
        if (seq === gitSeq.current[side]) set(null)
      }
    },
    [connectedTo, ensureRemote],
  )

  useEffect(() => {
    void loadGit('left', leftPath)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leftPath, gitRefresh])

  useEffect(() => {
    void loadGit('right', rightPath)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rightPath, rightSource, gitRefresh])

  const loadRemote = useCallback(
    async (connection: Connection, path: string) => {
      if (!canConnect()) {
        setError('网页版需要先启动本地连接服务：点顶部的「启动本地服务」。')
        return
      }
      try {
        const sessionId = await ensureRemote(connection)
        if (!sessionId) return
        const listing = await backend.listRemote(sessionId, path)
        setRightPath(prettyPath(listing.path))
        setRightEntries(listing.entries.map(toEntry))
        setError('')
      } catch (err) {
        delete sessions.current[connection.id]
        setError(errorText(err))
      }
    },
    [ensureRemote],
  )

  useEffect(() => {
    void loadLocal(leftPath)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!connectedTo) {
      setRightEntries([])
      return
    }
    void loadRemote(connectedTo, rightPath)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rightSource])

  useEffect(() => {
    return () => {
      Object.values(sessions.current).forEach((id) => {
        backend.disconnect(id).catch(() => undefined)
      })
      sessions.current = {}
    }
  }, [])

  function changeRemote(id: string) {
    setRightSource(id)
    setRightPath('~')
    setRemoteSel(new Set())
    setRightEntries([])
  }

  function openDir(side: 'left' | 'right', entry: FileEntry) {
    if (entry.kind !== 'dir') return
    const current = side === 'left' ? leftPath : rightPath
    if (entry.name === '..') {
      const next = side === 'left' ? parentPath(current) : parentRemotePath(current)
      if (side === 'left') {
        setLeftPath(next)
        void loadLocal(next)
      } else if (connectedTo) {
        setRightPath(next)
        void loadRemote(connectedTo, next)
      }
      return
    }
    const next =
      entry.path ||
      (side === 'left' ? joinPath(current, entry.name) : joinRemotePath(current, entry.name))
    if (side === 'left') {
      setLeftPath(next)
      void loadLocal(next)
    } else if (connectedTo) {
      setRightPath(next)
      void loadRemote(connectedTo, next)
    }
  }

  async function makeFolder(side: 'left' | 'right') {
    const name = window.prompt('新建文件夹名称')
    if (!name?.trim()) return
    try {
      if (side === 'left') {
        await backend.mkdirLocal(joinPath(leftPath, name.trim()))
        await loadLocal(leftPath)
      } else if (connectedTo) {
        const sessionId = await ensureRemote(connectedTo)
        if (!sessionId) return
        await backend.mkdirRemote(sessionId, joinRemotePath(rightPath, name.trim()))
        await loadRemote(connectedTo, rightPath)
      }
      onToast('文件夹已创建')
    } catch (err) {
      onToast(errorText(err))
    }
  }

  async function copySelection() {
    if (busy) return
    const fromLeft = focus === 'left'
    const selected = fromLeft ? localSel : remoteSel
    const sourceEntries = (fromLeft ? leftEntries : rightEntries).filter((f) => selected.has(f.name))
    if (!selected.size) {
      onToast('请先勾选要传输的文件或文件夹')
      return
    }
    if (!canConnect()) {
      onToast('网页版需要先启动本地连接服务，再传输文件。')
      return
    }
    if (fromLeft && !connectedTo) {
      onToast('请先在右侧选择一个 SSH 连接')
      return
    }
    if (!fromLeft && !connectedTo) {
      onToast('右侧尚未连接远端')
      return
    }
    setBusy(true)
    try {
      let sessionId: string | null = null
      if (connectedTo) sessionId = await ensureRemote(connectedTo)
      if (!sessionId) return
      for (const entry of sourceEntries) {
        const targetDir = fromLeft ? rightPath : leftPath
        const targetEntries = fromLeft ? rightEntries : leftEntries
        if (targetEntries.some((item) => item.name === entry.name) && conflict === 'skip') {
          onToast(`已跳过同名项：${entry.name}`)
          continue
        }
        const joinTarget = fromLeft ? joinRemotePath : joinPath
        const targetPath =
          conflict === 'rename'
            ? uniqueName(joinTarget(targetDir, entry.name), targetEntries)
            : joinTarget(targetDir, entry.name)
        const sourcePath = fromLeft
          ? entry.path ?? joinPath(leftPath, entry.name)
          : entry.path ?? joinRemotePath(rightPath, entry.name)
        const task: TransferTask = {
          id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: entry.name,
          direction: fromLeft ? 'upload' : 'download',
          size: entry.size,
          progress: 5,
          speed: '传输中',
          status: 'running',
        }
        setTasks((current) => retainTransferHistory([task, ...current]))
        let transferred = 0
        let failure: string | null = null
        let retryAttempt = 0
        for (;;) {
          try {
            transferred =
              fromLeft && sessionId
                ? await backend.upload(sessionId, sourcePath, targetPath)
                : await backend.download(sessionId!, sourcePath, targetPath)
            failure = null
            break
          } catch (err) {
            const message = errorText(err)
            if (retryAttempt >= TRANSFER_RETRY_LIMIT || !isTransientTransferError(message)) {
              failure = message
              break
            }
            retryAttempt += 1
            const waitMs = transferRetryDelayMs(retryAttempt)
            const waitSeconds = Math.round(waitMs / 100) / 10
            setTasks((current) =>
              current.map((item) =>
                item.id === task.id
                  ? {
                      ...item,
                      retryAttempt,
                      speed: `第 ${retryAttempt}/${TRANSFER_RETRY_LIMIT} 次重试 · ${waitSeconds}s 后`,
                    }
                  : item,
              ),
            )
            onToast(`${entry.name} 传输中断，${waitSeconds}s 后第 ${retryAttempt} 次重试`)
            await new Promise((resolve) => setTimeout(resolve, waitMs))
          }
        }
        if (failure !== null) {
          setTasks((current) =>
            current.map((item) =>
              item.id === task.id
                ? {
                    ...item,
                    status: 'failed',
                    retryAttempt,
                    error: failure,
                    speed: failure,
                  }
                : item,
            ),
          )
          onToast(`${entry.name} 传输失败：${failure}`)
          continue
        }
        setTasks((current) =>
          current.map((item) =>
            item.id === task.id
              ? {
                  ...item,
                  progress: 100,
                  status: 'done',
                  size: formatSize(transferred, 'file'),
                  speed: '完成',
                  retryAttempt: retryAttempt || undefined,
                  error: undefined,
                }
              : item,
          ),
        )
      }
      if (fromLeft) {
        setLocalSel(new Set())
        if (connectedTo) await loadRemote(connectedTo, rightPath)
      } else {
        setRemoteSel(new Set())
        await loadLocal(leftPath)
      }
      onToast('传输完成')
    } catch (err) {
      onToast(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="transfer-view">
      <div className="transfer-head">
        <div className="transfer-title">
          <h2>文件传输</h2>
          <p>在本机与远端之间传输。双击目录进入，勾选文件后点击复制；所有读写都直接发生在真实文件系统上。</p>
        </div>
        <div className="transfer-tools">
          <div style={{ position: 'relative' }}>
            <select className="select" value={conflict} onChange={(e) => setConflict(e.target.value)} aria-label="同名文件处理">
              <option value="skip">同名跳过</option>
              <option value="replace">同名覆盖</option>
              <option value="rename">自动重命名</option>
            </select>
            <ChevronDown size={13} style={selectChevron} />
          </div>
          <button type="button" className="btn btn-primary" style={{ height: 38 }} onClick={() => void copySelection()} disabled={busy}>
            {busy ? <Loader2 size={15} className="spin" /> : <ArrowRight size={15} />}
            {busy ? '传输中' : '复制'}
          </button>
        </div>
      </div>

      {error ? (
        <div className="transfer-error" role="alert">
          <span>{error}</span>
          <button type="button" className="mini-btn" onClick={() => setError('')} aria-label="关闭提示">
            <X size={13} />
          </button>
        </div>
      ) : null}

      <div className="panes">
        <FilePane
          side="left"
          label="本地"
          path={leftPath}
          onPath={(path) => { setLeftPath(path); void loadLocal(path) }}
          source="local"
          connections={[]}
          local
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
          onRefresh={() => void loadLocal(leftPath)}
          onNewFolder={() => void makeFolder('left')}
          git={leftGit}
          onGitRefresh={() => setGitRefresh((value) => value + 1)}
        />
        <FilePane
          side="right"
          label={connectedTo?.name ?? '远端'}
          path={rightPath}
          onPath={(path) => { setRightPath(path); if (connectedTo) void loadRemote(connectedTo, path) }}
          source={rightSource}
          onSource={changeRemote}
          connections={remoteConns}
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
          onRefresh={() => { if (connectedTo) void loadRemote(connectedTo, rightPath) }}
          onNewFolder={() => void makeFolder('right')}
          git={rightGit}
          onGitRefresh={() => setGitRefresh((value) => value + 1)}
          emptyHint={
            remoteConns.length === 0
              ? '还没有 SSH 连接，请先在「连接管理」中创建'
              : '选择上方的 SSH 连接后即可浏览远端目录'
          }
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
                <span style={{ color: t.status === 'done' ? 'var(--success)' : t.status === 'failed' ? 'var(--warning)' : 'var(--text-3)', fontSize: 10 }}>
                  {t.status === 'done'
                    ? '完成'
                    : t.status === 'failed'
                      ? `失败${t.retryAttempt ? ` · 重试 ${t.retryAttempt}/${TRANSFER_RETRY_LIMIT}` : ''}`
                      : t.status === 'paused'
                        ? '已暂停'
                        : `${t.progress}%`}
                </span>
                {t.status === 'done' ? <Check size={11} color="var(--success)" /> : null}
              </div>
              <div className={`progress ${t.status === 'done' ? 'done' : t.status === 'failed' || t.status === 'paused' ? 'paused' : ''}`}>
                <i style={{ width: `${t.progress}%` }} />
              </div>
              <div className="task-sub">
                <span>{t.size}</span>
                <span>·</span>
                <span>{t.direction === 'upload' ? '上传' : '下载'}</span>
                <span>·</span>
                <span title={t.error}>{t.speed}</span>
              </div>
            </div>
          ))}
          {tasks.length === 0 ? (
            <div className="transfer-empty">勾选文件并点击「复制」，传输会立即开始并记录在这里。</div>
          ) : null}
        </div>
      </div>
      <div className="transfer-hint">
        左侧始终是本机目录；右侧选择 SSH 连接后浏览远端。目录也可以递归上传或下载。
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
  onNewFolder,
  git,
  onGitRefresh,
  emptyHint,
}: {
  side: 'left' | 'right'
  label: string
  path: string
  onPath: (p: string) => void
  source: PaneSource
  onSource?: (s: PaneSource) => void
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
  onNewFolder: () => void
  git?: GitStatus | null
  onGitRefresh?: () => void
  emptyHint?: string
}) {
  const [draft, setDraft] = useState(() => prettyPath(path))
  useEffect(() => setDraft(prettyPath(path)), [path])
  const showParent = path !== '/' && path !== '~'
  const rows = showParent
    ? [{ name: '..', kind: 'dir' as const, size: '—', modified: '', permission: '', owner: '' }, ...entries]
    : entries
  return (
    <section
      className="pane"
      style={focused ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 1px var(--accent)' } : undefined}
      onMouseDown={onFocus}
    >
      <div className="pane-head">
        <span style={{ color: 'var(--text-3)', display: 'grid', placeItems: 'center' }}>
          <Folder size={16} />
        </span>
        <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
          <select
            className="select"
            value={source}
            onChange={(e) => onSource?.(e.target.value)}
            aria-label={`${side === 'left' ? '左侧' : '右侧'}连接`}
            style={{ width: '100%' }}
            disabled={local}
          >
            <option value="local">本地</option>
            {connections.map((c) => (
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
        <button type="button" className="icon-btn" title="新建文件夹" aria-label="新建文件夹" onClick={onNewFolder}>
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
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              onPath(draft)
              ;(e.target as HTMLInputElement).blur()
            }
          }}
          onBlur={() => {
            if (draft !== path) onPath(draft)
          }}
          aria-label="当前路径"
          spellCheck={false}
        />
        <button type="button" className="mini-btn" aria-label="返回上一级" onClick={() => onPath(parentPath(path))}>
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

      {git ? (
        <div className="git-bar" title={`Git 仓库：${git.root}`}>
          <GitBranch size={12} />
          <b>{git.branch}</b>
          {git.upstream ? (
            <span className="git-upstream">
              {git.upstream === git.branch ? '' : git.upstream}
              {git.ahead ? ` ↑${git.ahead}` : ''}
              {git.behind ? ` ↓${git.behind}` : ''}
            </span>
          ) : null}
          {git.clean ? (
            <span className="git-clean">✓ 干净</span>
          ) : (
            <span className="git-counts">
              {git.conflicted ? <em className="conflict">冲突 {git.conflicted}</em> : null}
              {git.staged ? <em className="staged">已暂存 {git.staged}</em> : null}
              {git.modified ? <em className="modified">未暂存 {git.modified}</em> : null}
              {git.untracked ? <em className="untracked">未跟踪 {git.untracked}</em> : null}
            </span>
          )}
          {git.commit ? (
            <span className="git-commit" title={`${git.commit.hash} · ${git.commit.author} · ${git.commit.subject}`}>
              <GitCommit size={11} />
              {git.commit.hash} · {git.commit.relative}
            </span>
          ) : null}
          {onGitRefresh ? (
            <button
              type="button"
              className="mini-btn git-refresh"
              aria-label="刷新 Git 状态"
              title="刷新 Git 状态"
              onClick={onGitRefresh}
            >
              <RefreshCw size={11} />
            </button>
          ) : null}
        </div>
      ) : null}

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
            {rows.map((f) => (
              <tr
                key={f.name}
                className={selected.has(f.name) ? 'sel' : ''}
                onDoubleClick={() => onOpen(f)}
                onClick={() => {
                  onFocus()
                  if (f.name === '..') return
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
            <Folder size={20} />
            <div>{emptyHint ?? '目录为空'}</div>
          </div>
        ) : null}
      </div>

      <div className="pane-foot">
        <span>
          {selected.size}/{entries.length}
        </span>
        <span>·</span>
        <span>{prettyPath(path)}</span>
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
