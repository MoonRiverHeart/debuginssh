import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ArrowDownToLine,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerDownLeft,
  Filter,
  History,
  ListFilter,
  Pause,
  Pin,
  Play,
  Search,
  Send,
  Sparkles,
  X,
} from 'lucide-react'
import type { CommandTemplate, Connection, HistoryEntry, LogLevel, LogLine } from '../types'
import { LOG_LINES, LOG_LEVEL_COLORS } from '../data'
import { COMMAND_HISTORY_LIMIT, COMMAND_HISTORY_UI_LIMIT, LOG_LEVELS } from '../mechanics'
import { CommandText, RichText } from '../format'
import { Toast } from './ui'

const ALL_LEVELS: LogLevel[] = [...LOG_LEVELS]

function countByLevel(lines: LogLine[]): Record<LogLevel, number> {
  const counts = { TRACE: 0, DEBUG: 0, INFO: 0, WARN: 0, ERROR: 0 } as Record<LogLevel, number>
  for (const line of lines) counts[line.level] += 1
  return counts
}

export function TerminalView({
  connection,
  status,
  history,
  templates,
  seedCommand,
  onSeedUsed,
  historySeed,
  onHistorySeedUsed,
  onRecord,
  onToast,
}: {
  connection: Connection
  status: 'connecting' | 'online' | 'closed'
  history: HistoryEntry[]
  templates: CommandTemplate[]
  seedCommand?: string
  onSeedUsed?: () => void
  historySeed?: boolean
  onHistorySeedUsed?: () => void
  onRecord: (entry: HistoryEntry) => void
  onToast: (text: string) => void
}) {
  const [lines, setLines] = useState<LogLine[]>(LOG_LINES)
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<'text' | 'regex'>('text')
  const [levels, setLevels] = useState<Set<LogLevel>>(new Set(ALL_LEVELS))
  const [levelsOpen, setLevelsOpen] = useState(false)
  // Panels stay out of the way until asked for: the log is the canvas.
  const [showHistory, setShowHistory] = useState(false)
  const [showTemplates, setShowTemplates] = useState(false)
  const [input, setInput] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(
    new Set(LOG_LINES.filter((l) => l.level === 'ERROR').map((l) => l.id)),
  )
  const [historyQuery, setHistoryQuery] = useState('')
  const [paused, setPaused] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const levelButtonRef = useRef<HTMLButtonElement>(null)
  const levelPopRef = useRef<HTMLDivElement>(null)
  const templateButtonRef = useRef<HTMLButtonElement>(null)
  const templatePopRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)

  const allOn = levels.size === ALL_LEVELS.length
  const levelCounts = useMemo(() => countByLevel(lines), [lines])

  const regexError = useMemo(() => {
    if (mode !== 'regex' || !query) return ''
    try {
      new RegExp(query, 'i')
      return ''
    } catch {
      return '正则表达式无效'
    }
  }, [mode, query])

  const filtered = useMemo(() => {
    if (regexError) return []
    let re: RegExp | null = null
    if (query) {
      try {
        re =
          mode === 'regex'
            ? new RegExp(query, 'i')
            : new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      } catch {
        re = null
      }
    }
    return lines.filter((l) => {
      if (!levels.has(l.level)) return false
      if (!query) return true
      return re ? re.test(`${l.message} ${l.source} ${l.raw} ${l.detail ?? ''}`) : false
    })
  }, [lines, levels, mode, query, regexError])

  useEffect(() => {
    if (stickToBottom.current) {
      bottomRef.current?.scrollIntoView({ block: 'end' })
    }
  }, [filtered.length, status])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!seedCommand) return
    setInput(seedCommand)
    inputRef.current?.focus()
    onSeedUsed?.()
  }, [seedCommand, onSeedUsed])

  useEffect(() => {
    if (!historySeed) return
    setShowHistory(true)
    onHistorySeedUsed?.()
  }, [historySeed, onHistorySeedUsed])

  // Close the floating layer panels on Escape or a click outside.
  useEffect(() => {
    if (!levelsOpen && !showTemplates) return
    function onDown(event: PointerEvent) {
      const target = event.target as Node
      if (
        levelsOpen &&
        !levelPopRef.current?.contains(target) &&
        !levelButtonRef.current?.contains(target)
      ) {
        setLevelsOpen(false)
      }
      if (
        showTemplates &&
        !templatePopRef.current?.contains(target) &&
        !templateButtonRef.current?.contains(target)
      ) {
        setShowTemplates(false)
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setLevelsOpen(false)
        setShowTemplates(false)
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [levelsOpen, showTemplates])

  function toggleAllLevels() {
    setLevels((prev) => (prev.size === ALL_LEVELS.length ? new Set<LogLevel>() : new Set(ALL_LEVELS)))
  }

  function submit() {
    const command = input.trim()
    if (!command) return
    const now = new Date()
    const time = now.toLocaleTimeString('zh-CN', { hour12: false })
    onRecord({
      id: `h-${Date.now()}`,
      command,
      time,
      date: '今天',
      host: connection.host,
      exitCode: 0,
      duration: '0.06s',
    })
    setInput('')
    setShowTemplates(false)
    const stamp =
      now.toLocaleTimeString('zh-CN', { hour12: false }) +
      '.' +
      String(now.getMilliseconds()).padStart(3, '0')
    const additions: LogLine[] = [
      {
        id: `cmd-${Date.now()}-0`,
        time: stamp,
        level: 'INFO',
        source: 'shell',
        message: `${connection.username}@${connection.host}:~$ ${command}`,
        raw: `${connection.username}@${connection.host.split('.')[0]}:~$ ${command}`,
      },
    ]
    if (command.includes('docker compose ps')) {
      additions.push(
        {
          id: `cmd-${Date.now()}-1`,
          time: stamp,
          level: 'INFO',
          source: 'docker',
          message: 'NAME                STATUS                   PORTS',
          raw: 'NAME STATUS PORTS',
        },
        {
          id: `cmd-${Date.now()}-2`,
          time: stamp,
          level: 'INFO',
          source: 'docker',
          message: 'app-api-1           Up 18 days (healthy)     127.0.0.1:3000->3000/tcp',
          raw: 'app-api-1 Up 18 days',
        },
        {
          id: `cmd-${Date.now()}-3`,
          time: stamp,
          level: 'INFO',
          source: 'docker',
          message: 'app-web-1           Up 18 days (healthy)     0.0.0.0:80->80/tcp, 0.0.0.0:443->443/tcp',
          raw: 'app-web-1 Up 18 days',
        },
      )
    } else if (command.startsWith('df -h')) {
      additions.push({
        id: `cmd-${Date.now()}-4`,
        time: stamp,
        level: 'INFO',
        source: 'shell',
        message:
          'Filesystem      Size  Used Avail Use% Mounted on\n/dev/vda1        50G   31G   19G  62% /\n/dev/vdb1       200G  156G   44G  78% /var/log',
        raw: 'Filesystem Size Used Avail Use% Mounted on',
      })
    } else if (command.includes('systemctl status')) {
      additions.push({
        id: `cmd-${Date.now()}-5`,
        time: stamp,
        level: 'INFO',
        source: 'systemd',
        message:
          '● api.service - DebugInSSH API server\n     Loaded: loaded (/etc/systemd/system/api.service; enabled)\n     Active: active (running) since Fri 2026-11-28 03:12:41 CST; 1 day 11h ago',
        raw: 'api.service active running',
      })
    } else if (command.startsWith('tail')) {
      additions.push(
        {
          id: `cmd-${Date.now()}-6`,
          time: stamp,
          level: 'INFO',
          source: 'nginx',
          message: '10.20.0.77 - - "GET /api/v1/orders HTTP/2.0" 200 198 "-" "Mozilla/5.0"',
          raw: 'GET /api/v1/orders 200',
        },
        {
          id: `cmd-${Date.now()}-7`,
          time: stamp,
          level: 'WARN',
          source: 'nginx',
          message:
            'upstream response time 2.4s exceeds warn threshold 2.0s — uri=/api/v1/reports/daily',
          raw: 'upstream response time 2.4s',
        },
      )
    } else {
      additions.push({
        id: `cmd-${Date.now()}-8`,
        time: stamp,
        level: 'DEBUG',
        source: 'shell',
        message: `[演示] 命令已记录：${command}\n提示：网页演示版不会建立真实 SSH 连接，命令仅用于展示交互。`,
        raw: `[demo] ${command}`,
      })
    }
    stickToBottom.current = true
    setLines((l) => [...l, ...additions])
  }

  function exportLogs() {
    const content = filtered.map((l) => (l.detail ? `${l.raw}\n${l.detail}` : l.raw)).join('\n')
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `debuginssh-${connection.host}-${new Date().toISOString().slice(0, 10)}.log`
    a.click()
    URL.revokeObjectURL(url)
    onToast(`已导出 ${filtered.length} 行日志`)
  }

  // 0x19ede90 persists up to 500 entries; the original dock renders the newest 40.
  const recentHistory = history.slice(0, COMMAND_HISTORY_UI_LIMIT)
  const visibleHistory = recentHistory.filter(
    (h) =>
      !historyQuery ||
      h.command.toLowerCase().includes(historyQuery.toLowerCase()) ||
      h.host.includes(historyQuery),
  )
  const dates = Array.from(new Set(visibleHistory.map((h) => h.date)))

  if (status === 'connecting') {
    return (
      <div className="terminal-view">
        <div className="terminal-empty">
          <div className="term-spinner" />
          <div>
            正在建立安全连接 · {connection.username}@{connection.host}:{connection.port}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>协商加密算法与主机密钥…</div>
        </div>
      </div>
    )
  }

  return (
    <div className="terminal-view">
      <header className="term-head">
        <div className="term-identity">
          <div className="term-name">
            <span className={`status-dot ${status === 'closed' ? 'offline' : 'online'}`} />
            {connection.name}
            <span className="term-chip" style={{ height: 20, fontSize: 10 }}>
              演示会话
            </span>
          </div>
          <div className="term-host">
            {connection.username}@{connection.host}:{connection.port} · {connection.type}
          </div>
        </div>
        <div className="term-head-spacer" />
        <span className="term-chip term-chip-quiet">UTF-8</span>
        <span className="term-chip term-chip-quiet">xterm-256color</span>
        <span className="term-chip" style={{ color: 'var(--success)' }}>
          {connection.latency ?? 18} ms
        </span>
        <button
          type="button"
          className={`icon-btn term-history-btn ${showHistory ? 'on' : ''}`}
          title="命令历史"
          aria-label="命令历史"
          aria-pressed={showHistory}
          onClick={() => setShowHistory((value) => !value)}
        >
          <History size={17} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title="导出过滤后的日志"
          aria-label="导出日志"
          onClick={exportLogs}
        >
          <ArrowDownToLine size={17} />
        </button>
        <button
          type="button"
          className={`icon-btn ${paused ? 'on' : ''}`}
          title={paused ? '继续接收输出' : '暂停接收输出'}
          aria-label={paused ? '继续接收输出' : '暂停接收输出'}
          onClick={() => {
            setPaused(!paused)
            onToast(paused ? '已恢复接收终端输出' : '已暂停接收终端输出')
          }}
        >
          {paused ? <Play size={16} /> : <Pause size={16} />}
        </button>
      </header>

      <div className="filter-bar">
        <div className="filter-input">
          <Search size={14} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={mode === 'regex' ? '按正则过滤日志，例如 error|timeout' : '按文本过滤日志输出…'}
            aria-label="过滤终端输出"
          />
          {query ? (
            <button type="button" className="mini-btn" aria-label="清空过滤" onClick={() => setQuery('')}>
              <X size={13} />
            </button>
          ) : null}
        </div>
        <div className="filter-mode" role="group" aria-label="过滤模式">
          <button type="button" className={mode === 'text' ? 'on' : ''} onClick={() => setMode('text')}>
            文本
          </button>
          <button type="button" className={mode === 'regex' ? 'on' : ''} onClick={() => setMode('regex')}>
            正则
          </button>
        </div>
        <div className="filter-level-wrap">
          <button
          ref={levelButtonRef}
          type="button"
          className={`filter-level-btn ${levelsOpen ? 'on' : ''} ${!allOn ? 'filtered' : ''}`}
          aria-expanded={levelsOpen}
          aria-label="选择日志级别"
          onClick={() => setLevelsOpen((value) => !value)}
        >
          <ListFilter size={14} />
          级别
          <span className="filter-level-count">
            {levels.size}/{ALL_LEVELS.length}
          </span>
          <ChevronDown
            size={12}
            style={{ transform: levelsOpen ? 'rotate(180deg)' : undefined, transition: 'transform 120ms' }}
          />
        </button>
          {levelsOpen ? (
          <div className="filter-pop" ref={levelPopRef} role="group" aria-label="日志级别筛选">
            <div className="filter-pop-head">
              <span>显示哪些日志</span>
              <span className="filter-pop-hint">{allOn ? '全部显示' : levels.size === 0 ? '全部隐藏' : `显示 ${levels.size} 个级别`}</span>
            </div>
            <button
              type="button"
              className={`filter-all-tile ${allOn ? 'on' : ''}`}
              aria-pressed={allOn}
              onClick={toggleAllLevels}
            >
              <span className="filter-all-mark">
                <span className="level-chip on" style={{ color: 'var(--text)' }}>
                  ALL
                </span>
              </span>
              <span className="filter-all-copy">
                <b>全部级别</b>
                <small>{allOn ? '再次点击可全部关闭' : '点击打开全部级别'}</small>
              </span>
              <span className="filter-all-state">{allOn ? <Check size={14} /> : null}</span>
            </button>
            <div className="filter-level-grid">
              {ALL_LEVELS.map((level) => {
                const on = levels.has(level)
                return (
                  <button
                    type="button"
                    key={level}
                    className={`filter-level-tile ${on ? 'on' : ''}`}
                    style={{ color: on ? LOG_LEVEL_COLORS[level] : undefined }}
                    aria-pressed={on}
                    onClick={() => {
                      const next = new Set(levels)
                      if (next.has(level)) next.delete(level)
                      else next.add(level)
                      setLevels(next)
                    }}
                  >
                    <span
                      className={`level-chip ${on ? 'on' : ''}`}
                      style={{ color: on ? LOG_LEVEL_COLORS[level] : undefined }}
                    >
                      {level}
                    </span>
                    <span className="filter-level-count-num">{levelCounts[level]}</span>
                  </button>
                )
              })}
            </div>
            <div className="filter-pop-foot">
              <button
                type="button"
                className="text-btn"
                onClick={() => setLevels(new Set(ALL_LEVELS))}
              >
                重置为全部
              </button>
              <span>点击 ALL 可一键开 / 关</span>
            </div>
          </div>
        ) : null}
        </div>
        <div className="filter-count" style={regexError ? { color: 'var(--danger)' } : undefined}>
          {regexError ? (
            regexError
          ) : (
            <>
              <b>{filtered.length}</b> / {lines.length} 行
            </>
          )}
        </div>

      </div>

      <div className="terminal-main">
        <div
          className="log-scroll"
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget
            stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
          }}
        >
          <div className="term-boot">
            <div>
              <span style={{ color: 'var(--success)' }}>✓</span> 已连接到 {connection.host}:{connection.port} · OpenSSH_9.6p1 ·{' '}
              {connection.latency ?? 18}ms
            </div>
            <div style={{ color: 'var(--text-3)' }}>Last login: Sat Nov 29 14:30:12 2026 from 10.20.0.77</div>
            <div style={{ color: 'var(--text-3)' }}>
              {connection.username}@{connection.host}:~$ tail -n 200 -f /var/log/app/app.log
            </div>
          </div>

          {filtered.map((line) => {
            const isOpen = expanded.has(line.id)
            return (
              <div
                key={line.id}
                className={`log-line level-${line.level.toLowerCase()} ${
                  line.source === 'shell' && line.message.includes('$ ') ? 'log-command-line' : ''
                }`}
              >
                <span className="log-time">{line.time}</span>
                <span className="log-level" style={{ color: LOG_LEVEL_COLORS[line.level] }}>
                  {line.level}
                </span>
                <span className="log-source">{line.source}</span>
                <span
                  className="log-msg"
                  onClick={() => {
                    if (!line.detail) return
                    const next = new Set(expanded)
                    if (next.has(line.id)) next.delete(line.id)
                    else next.add(line.id)
                    setExpanded(next)
                  }}
                  style={{ cursor: line.detail ? 'pointer' : 'default' }}
                  title={line.detail ? '点击展开/收起详情' : undefined}
                >
                  <RichText text={line.message} query={query} mode={mode} />
                  {line.detail ? (
                    <ChevronRight
                      size={12}
                      style={{
                        marginLeft: 7,
                        display: 'inline-block',
                        transform: isOpen ? 'rotate(90deg)' : 'none',
                        color: 'var(--text-3)',
                        verticalAlign: 'middle',
                        transition: 'transform 120ms ease',
                      }}
                    />
                  ) : null}
                </span>
                <div className="log-line-actions">
                  <button
                    type="button"
                    className="mini-btn"
                    aria-label="复制这一行"
                    title="复制这一行"
                    onClick={() => {
                      navigator.clipboard?.writeText(line.raw).catch(() => undefined)
                      onToast('日志行已复制')
                    }}
                  >
                    <Copy size={12} />
                  </button>
                </div>
                {line.detail && isOpen ? (
                  <pre className="log-detail">
                    <RichText text={line.detail} query={query} mode={mode} />
                  </pre>
                ) : null}
              </div>
            )
          })}
          {filtered.length === 0 && !regexError && levels.size === 0 ? (
            <div className="terminal-empty" style={{ minHeight: 260 }}>
              <ListFilter size={24} />
              <div>所有日志级别都已隐藏</div>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ height: 32 }}
                onClick={() => setLevels(new Set(ALL_LEVELS))}
              >
                显示全部级别
              </button>
            </div>
          ) : filtered.length === 0 && !regexError ? (
            <div className="terminal-empty" style={{ minHeight: 260 }}>
              <Filter size={24} />
              <div>没有匹配的日志行</div>
              <div style={{ fontSize: 11.5 }}>试试更短的关键词，或打开更多日志级别</div>
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>

        {showHistory ? (
          <>
            <button
              type="button"
              className="history-dismiss"
              aria-label="关闭命令历史"
              onClick={() => setShowHistory(false)}
            />
            <aside className="history-panel floating" role="dialog" aria-label="命令历史">
              <div className="history-head">
                <History size={15} />
                命令历史
                <span style={{ marginLeft: 'auto', color: 'var(--text-3)', fontWeight: 400, fontSize: 11 }}>
                  最近 {Math.min(history.length, COMMAND_HISTORY_UI_LIMIT)} / {history.length} 条
                </span>
                <button
                  type="button"
                  className="mini-btn"
                  aria-label="关闭命令历史"
                  onClick={() => setShowHistory(false)}
                >
                  <X size={13} />
                </button>
              </div>
              <div className="history-search">
                <Search size={13} />
                <input
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder="搜索命令或主机…"
                  aria-label="搜索命令历史"
                />
              </div>
              <div className="history-list">
                {dates.map((date) => (
                  <div key={date}>
                    <div className="history-date">{date}</div>
                    {visibleHistory
                      .filter((h) => h.date === date)
                      .map((h) => (
                        <div
                          key={h.id}
                          className="history-item"
                          onClick={() => {
                            setInput(h.command)
                            inputRef.current?.focus()
                          }}
                          title="点击填入命令栏"
                        >
                          <div className="history-cmd">
                            <CommandText text={h.command} />
                          </div>
                          <div className="history-meta">
                            <span>{h.time}</span>
                            <span>·</span>
                            <span>{h.host}</span>
                            <span className={`exit-badge ${h.exitCode === 0 ? '' : 'fail'}`}>exit {h.exitCode}</span>
                            <span style={{ marginLeft: 'auto' }}>{h.duration}</span>
                            {h.pinned ? <Pin size={11} className="pin-dot" /> : null}
                          </div>
                          <div className="history-actions">
                            <button
                              type="button"
                              className="mini-btn"
                              aria-label="复制命令"
                              onClick={(e) => {
                                e.stopPropagation()
                                navigator.clipboard?.writeText(h.command).catch(() => undefined)
                                onToast('命令已复制')
                              }}
                            >
                              <Copy size={12} />
                            </button>
                            <button
                              type="button"
                              className="mini-btn"
                              aria-label="重新执行"
                              onClick={(e) => {
                                e.stopPropagation()
                                setInput(h.command)
                                inputRef.current?.focus()
                              }}
                            >
                              <CornerDownLeft size={12} />
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                ))}
                {visibleHistory.length === 0 ? (
                  <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-3)', fontSize: 11.5 }}>
                    没有匹配的命令
                  </div>
                ) : null}
              </div>
              <div className="history-foot">
                空白命令不保存 · 最多 {COMMAND_HISTORY_LIMIT} 条 · 同一命令只留最新
              </div>
            </aside>
          </>
        ) : null}
      </div>

      <div className="command-bar" style={{ position: 'relative' }}>
        <span className="prompt">
          <span className="user">{connection.username}</span>@
          <span className="user">{connection.host}</span>:
          <span className="path">~</span>$
        </span>
        <div className="command-input">
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit()
              if (e.key === 'ArrowUp' && !input) {
                e.preventDefault()
                const last = history[0]
                if (last) setInput(last.command)
              }
            }}
            placeholder="输入命令并回车，会自动记录到命令历史…"
            aria-label="命令输入"
            spellCheck={false}
          />
          <span className="hint">↑ 上一条</span>
        </div>
        <button
          ref={templateButtonRef}
          type="button"
          className={`icon-btn ${showTemplates ? 'on' : ''}`}
          title="快捷命令"
          aria-label="快捷命令"
          aria-expanded={showTemplates}
          onClick={() => setShowTemplates((value) => !value)}
        >
          <Sparkles size={17} />
        </button>
        <button type="button" className="btn btn-primary" style={{ height: 38 }} onClick={submit}>
          <Send size={14} />
          发送
        </button>

        {showTemplates ? (
          <div className="template-pop" role="menu" ref={templatePopRef}>
            <div className="template-pop-head">
              <span>快捷命令</span>
              <button type="button" className="mini-btn" onClick={() => setShowTemplates(false)} aria-label="关闭">
                <X size={13} />
              </button>
            </div>
            {templates.slice(0, 5).map((t) => (
              <button
                type="button"
                key={t.id}
                className="template-item"
                onClick={() => {
                  setInput(t.command)
                  setShowTemplates(false)
                  inputRef.current?.focus()
                }}
              >
                <span className="template-name">{t.name}</span>
                <span className="template-cmd">
                  <CommandText text={t.command} />
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}
