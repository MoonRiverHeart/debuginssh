import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  ArrowDownToLine,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  CornerDownLeft,
  FileDown,
  Filter,
  History,
  Inbox,
  ListFilter,
  Pause,
  Pin,
  Play,
  RotateCw,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import type { AiAnalysisSettings, CommandTemplate, Connection, HistoryEntry, LogLevel, LogLine, StagedEntry } from '../types'
import type { LogUnit } from '../features'
import { LOG_LEVEL_COLORS } from '../data'
import {
  COMMAND_HISTORY_LIMIT,
  COMMAND_HISTORY_UI_LIMIT,
  LOG_LEVELS,
  REMOTE_COMMAND_MAX_BYTES,
  TERMINAL_OUTPUT_DROP_PREFIX,
  TERMINAL_OUTPUT_RESYNC_NOTICE,
  TERMINAL_OUTPUT_WARN_INTERVAL_MS,
  capTerminalOutput,
  terminalOutputDropNotice,
  truncateNetworkDeviceOutput,
  validateRemoteCommand,
  type TerminalRenderer,
} from '../mechanics'
import { CommandText, RichText } from '../format'
import { aiSupported, backend, errorText, localShellSupported, shellSupported, telnetSupported, type AuthInput, type ConnectInfo } from '../api'
import { decodeShellEscapes, looksLikeFullScreen, renderTerminalLine, TerminalScreen } from '../term'
import { loadState, saveState } from '../storage'
import {
  AI_BEAUTIFY_REQUEST_DEFAULT,
  aiAnalysisKey,
  buildAiBeautifyPrompt,
  buildAiFailurePrompt,
  buildAiPrompt,
  buildAiPromptFromText,
  buildLogUnits,
  filterTerminalLines,
  isCommandEcho,
  lastSentence,
  createStagedEntry,
  filterLogUnits,
  filterStagedEntries,
  groupLogLines,
  matchFilterHistory,
  normalizeAiRecords,
  normalizeFilterHistory,
  probeLocalShell,
  pushFilterHistory,
  resolveConnectionPort,
  retainAiRecords,
  STAGING_LIMIT,
  STALE_SERVICE_MESSAGE,
  looksLikeSshService,
  unitDurationLabel,
  unitPlainText,
  type AiAnalysisMode,
  type SavedAiAnalysis,
} from '../features'
import { MarkdownView } from '../markdown'
import { validateBeautifiedHtml } from '../beautify'

const ALL_LEVELS: LogLevel[] = [...LOG_LEVELS]

/* cmd.exe and PowerShell both say "not recognized" when a Linux command is
   typed on a Windows host; a short hint is friendlier than the raw error. */
const WINDOWS_COMMAND_MISS =
  /不是内部或外部命令|is not recognized as (?:an internal or external command|the name of a cmdlet|a name of a cmdlet)|CommandNotFoundException|无法将.+项识别为/i

/* A PTY paints a screen: zsh and oh-my-pwsh redraw their prompt with carriage
   returns and erase-line sequences. `renderTerminalLine` replays those edits on
   a line buffer, so the log shows the prompt once instead of gluing every
   redraw together, and drops colour/title escapes. */
function cleanShellText(text: string): string {
  return decodeShellEscapes(renderTerminalLine(text))
}

/* Replay a full-screen program's rows into its final visible screen (#36).
   A lone CSI H is not enough: `clear` and some shell prompts use it too, and
   replaying those would hide ordinary local-terminal output (#48). Alt-screen
   is conclusive; otherwise the command must be a known screen program and the
   output must contain a clear-screen frame. */
function replayUnitScreen(unit: LogUnit, cols: number): string | null {
  const ansi = unit.lines.map((line) => line.ansi).filter((line): line is string => line !== undefined)
  if (!looksLikeFullScreen(unit.command, ansi)) return null
  const screen = new TerminalScreen(Math.max(80, cols), 40)
  for (const line of ansi) screen.feedLine(line)
  const text = screen.snapshot()
  /* If the replay produced nothing, keep the ordinary rows instead of an
     empty body — a wrong screen guess must never look like a dead terminal. */
  return text.trim() ? text : null
}

const SHELL_LIVE_ID = 'shell-live'

function countByLevel(lines: LogLine[]): Record<LogLevel, number> {
  const counts = { TRACE: 0, DEBUG: 0, INFO: 0, WARN: 0, ERROR: 0 } as Record<LogLevel, number>
  for (const line of lines) counts[line.level] += 1
  return counts
}

function clock(): string {
  const now = new Date()
  return (
    now.toLocaleTimeString('zh-CN', { hour12: false }) +
    '.' +
    String(now.getMilliseconds()).padStart(3, '0')
  )
}

function inferLevel(text: string, error: boolean): LogLevel {
  if (error || /\b(error|failed|failure|exception|fatal|panic)\b/i.test(text)) return 'ERROR'
  if (/\bwarn(ing)?\b/i.test(text)) return 'WARN'
  return 'INFO'
}

function MarkMatch({ text, query }: { text: string; query: string }) {
  const needle = query.trim()
  if (!needle) return <>{text}</>
  const index = text.toLowerCase().indexOf(needle.toLowerCase())
  if (index < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, index + needle.length)}</mark>
      {text.slice(index + needle.length)}
    </>
  )
}

type LiveAiResult = {
  status: 'running' | 'done' | 'error'
  text: string
  at: number
  mode: AiAnalysisMode
  unitKey: string
  prompt?: string
}

function AnalysisPanel({
  result,
  title,
  onClose,
  onRetry,
  onCopy,
}: {
  result: LiveAiResult
  title: string
  onClose: () => void
  onRetry?: () => void
  onCopy: () => void
}) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const tail = result.status === 'done' ? lastSentence(result.text) : ''
  useEffect(() => {
    if (result.status !== 'done') return
    const body = bodyRef.current
    if (body) body.scrollTop = body.scrollHeight
  }, [result.status, result.text])
  return (
    <div className={`unit-analysis ${result.status} ${result.mode}`}>
      <div className="unit-analysis-head">
        <span>
          {result.mode === 'beautify' ? <Wand2 size={13} /> : <Bot size={13} />}
          {title}
          {result.status === 'running'
            ? result.mode === 'beautify'
              ? ' · 正在排版…'
              : ' · 正在读取终端输出…'
            : ''}
        </span>
        <div>
          {result.status !== 'running' ? (
            <button
              type="button"
              className="mini-btn"
              aria-label="复制结果"
              title="复制结果"
              onClick={onCopy}
            >
              <Copy size={12} />
            </button>
          ) : null}
          {result.status !== 'running' && onRetry ? (
            <button
              type="button"
              className="mini-btn"
              aria-label="重新运行"
              title="重新运行"
              onClick={onRetry}
            >
              <RotateCw size={12} />
            </button>
          ) : null}
          {result.status !== 'running' ? (
            <button type="button" className="mini-btn" aria-label="关闭分析结果" onClick={onClose}>
              <X size={12} />
            </button>
          ) : null}
        </div>
      </div>
      {result.status === 'running' ? (
        <div className="unit-analysis-loading" aria-live="polite">
          <span />
          <span />
          <span />
        </div>
      ) : result.status === 'error' ? (
        <pre className="unit-analysis-text error">{result.text}</pre>
      ) : (
        <div className="unit-analysis-body">
          <div className="unit-analysis-md" data-testid="ai-markdown" ref={bodyRef}>
            <MarkdownView text={result.text} />
          </div>
          {tail && result.text.length > tail.length + 40 ? (
            <div className="unit-analysis-last" title="AI 回复的最后一句">
              <span>最后一句</span>
              <p>{tail}</p>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}

/* The PTY must know the real window size: a fixed 120×32 made `ls` columnize
   for a much narrower screen (issue #33). */
function measureTerminalSize(element: HTMLElement | null): { cols: number; rows: number } {
  if (!element) return { cols: 120, rows: 32 }
  const root = getComputedStyle(document.documentElement)
  const font = root.getPropertyValue('--term-font').trim() || '12.5px'
  const weight = root.getPropertyValue('--term-weight').trim() || '400'
  const family =
    root.getPropertyValue('--font-mono').trim() ||
    'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
  const fontSize = Number.parseFloat(font) || 12.5
  const lineHeightVar = Number.parseFloat(root.getPropertyValue('--term-line-height')) || 1.12
  let charWidth = fontSize * 0.6
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (context) {
      context.font = `${weight} ${fontSize}px ${family}`
      const measured = context.measureText('MMMMMMMMMM').width / 10
      if (measured > 0) charWidth = measured
    }
  } catch {
    /* canvas is unavailable in a very old browser; the ratio above is usable */
  }
  const metaColumns = 282
  const horizontalPadding = 44
  const verticalPadding = 28
  const cols = Math.floor((element.clientWidth - metaColumns - horizontalPadding) / charWidth)
  const rows = Math.floor((element.clientHeight - verticalPadding) / (fontSize * lineHeightVar))
  return {
    cols: Math.max(40, Math.min(400, cols)),
    rows: Math.max(6, Math.min(200, rows)),
  }
}

export function TerminalView({
  sessionId,
  connection,
  local = false,
  auth,
  status,
  onStatus,
  history,
  templates,
  seedCommand,
  onSeedUsed,
  historySeed,
  onHistorySeedUsed,
  onRecord,
  staging,
  onStagingChange,
  errorSound,
  ai,
  renderer,
  onToast,
  onReconnect,
  onAuthFailed,
}: {
  sessionId: string
  connection: Connection
  local?: boolean
  auth?: AuthInput
  status: 'connecting' | 'online' | 'closed'
  onStatus: (status: 'connecting' | 'online' | 'closed') => void
  history: HistoryEntry[]
  templates: CommandTemplate[]
  seedCommand?: string
  onSeedUsed?: () => void
  historySeed?: boolean
  onHistorySeedUsed?: () => void
  onRecord: (entry: HistoryEntry) => void
  staging: StagedEntry[]
  onStagingChange: (next: StagedEntry[]) => void
  errorSound: boolean
  ai: AiAnalysisSettings
  renderer: TerminalRenderer
  onToast: (text: string) => void
  onReconnect?: () => void
  onAuthFailed?: () => void
}) {
  const [lines, setLines] = useState<LogLine[]>([])
  const [info, setInfo] = useState<ConnectInfo | null>(null)
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<'text' | 'regex'>('text')
  /* #46: by default a hit keeps its whole command unit for context; the toggle
     hides every non-matching row inside the units that do have a hit. */
  const [onlyMatching, setOnlyMatching] = useState<boolean>(() =>
    loadState('filterOnlyMatching', false),
  )
  const [levels, setLevels] = useState<Set<LogLevel>>(new Set(ALL_LEVELS))
  const [levelsOpen, setLevelsOpen] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [historyPinned, setHistoryPinned] = useState(() => loadState('historyPinned', false))
  const [suggestIndex, setSuggestIndex] = useState(0)
  const [suggestDismissed, setSuggestDismissed] = useState(false)
  const [historyIndex, setHistoryIndex] = useState(-1)
  const historyDraft = useRef('')
  const [showTemplates, setShowTemplates] = useState(false)
  const [input, setInput] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [historyQuery, setHistoryQuery] = useState('')
  const [filterHistory, setFilterHistory] = useState<string[]>(() =>
    normalizeFilterHistory(loadState('filterHistory', [])),
  )
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterIndex, setFilterIndex] = useState(-1)
  const [filterHistoryAll, setFilterHistoryAll] = useState(false)
  const [collapsedUnits, setCollapsedUnits] = useState<Set<string>>(new Set())
  const [timelineIndex, setTimelineIndex] = useState<number | null>(null)
  const [timelineHover, setTimelineHover] = useState<number | null>(null)
  const [unitQuery, setUnitQuery] = useState('')
  const [stagingOpen, setStagingOpen] = useState(false)
  const [stagingQuery, setStagingQuery] = useState('')
  const [aiResults, setAiResults] = useState<Record<string, LiveAiResult>>(() =>
    normalizeAiRecords(loadState('aiAnalysisRecords', {})),
  )
  /* Issue #31: one shared slot made a second analysis replace the first.
     Each result now stays open until its own close button is used. */
  const [openAnalysis, setOpenAnalysis] = useState<Set<string>>(() => new Set())
  const [connectFailure, setConnectFailure] = useState<{ message: string; at: number } | null>(null)
  const [aiMenuUnit, setAiMenuUnit] = useState<LogUnit | null>(null)
  const [aiMenuPos, setAiMenuPos] = useState<{ left: number; top: number } | null>(null)
  const [aiMenuRef, setAiMenuRef] = useState<HTMLDivElement | null>(null)
  const [beautifyDialog, setBeautifyDialog] = useState<{ unit: LogUnit; request: string } | null>(null)
  const ptySize = useRef({ cols: 120, rows: 32 })
  const telnetSshWarning = useRef(false)
  const currentUnitId = useRef('session')
  const pendingEcho = useRef<string | null>(null)
  const pendingEchoAt = useRef(0)
  const unitSeq = useRef(0)
  const lastErrorId = useRef<string | null>(null)
  const audioRef = useRef<AudioContext | null>(null)
  const lastBeep = useRef(0)
  const [paused, setPaused] = useState(false)
  const [running, setRunning] = useState(false)
  const [booted, setBooted] = useState(false)
  const [shellMode, setShellMode] = useState(false)
  const shellSeq = useRef(0)
  const shellRev = useRef(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  /* Issue #57: sending must leave the caret in the command box so the person
     can keep typing (answering a prompt, sending the next command). A tab that
     is mounted but hidden (display:none) must never take focus from the tab
     the person is actually looking at. */
  function focusInputSoon() {
    window.requestAnimationFrame(() => {
      const input = inputRef.current
      if (!input || input.disabled || input.offsetParent === null) return
      input.focus({ preventScroll: true })
    })
  }

  const levelButtonRef = useRef<HTMLButtonElement>(null)
  const levelPopRef = useRef<HTMLDivElement>(null)
  const templateButtonRef = useRef<HTMLButtonElement>(null)
  const templatePopRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)
  const lineId = useRef(0)
  /* Native terminal flow control (0x28374d0 / 0x212fa50): one tab keeps at
     most 8 × 16 KiB of display output and a saturated queue is announced at
     most once every 30 s. Counts accumulate between notices. */
  const droppedBytes = useRef(0)
  const dropNoticeAt = useRef(0)
  const windowsHintShown = useRef(false)
  const announcedClosed = useRef(false)

  const allOn = levels.size === ALL_LEVELS.length
  const levelCounts = useMemo(() => countByLevel(lines), [lines])

  useEffect(() => {
    saveState('historyPinned', historyPinned)
  }, [historyPinned])

  /* Issue #31: analyses are kept between openings (and reloads), so the same
     unit is not sent to the model twice. Running entries are not persisted. */
  useEffect(() => {
    const done: Record<string, SavedAiAnalysis> = {}
    for (const [key, value] of Object.entries(aiResults)) {
      if (value.status === 'running') continue
      done[key] = {
        status: value.status,
        text: value.text,
        at: value.at,
        mode: value.mode,
        unitKey: value.unitKey,
        ...(value.prompt ? { prompt: value.prompt } : {}),
      }
    }
    saveState('aiAnalysisRecords', retainAiRecords(done))
  }, [aiResults])

  useEffect(() => {
    if (!aiMenuUnit) return
    function onDown(event: MouseEvent) {
      if (aiMenuRef && !aiMenuRef.contains(event.target as Node)) setAiMenuUnit(null)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [aiMenuUnit, aiMenuRef])

  useEffect(() => {
    saveState('filterHistory', filterHistory)
  }, [filterHistory])

  useEffect(() => {
    saveState('filterOnlyMatching', onlyMatching)
  }, [onlyMatching])

  /* A quiet beep on a fresh ERROR line. Off by default (issue #17); the
     oscillator is created only when the setting is on, and a 2 s throttle
     keeps a burst of errors from turning into an alarm. */
  useEffect(() => {
    const newest = [...lines].reverse().find((line) => line.level === 'ERROR')
    if (!newest) return
    if (lastErrorId.current === newest.id) return
    lastErrorId.current = newest.id
    if (!errorSound) return
    if (Date.now() - lastBeep.current < 2000) return
    lastBeep.current = Date.now()
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      const ctx = audioRef.current ?? new Ctor()
      audioRef.current = ctx
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = 660
      gain.gain.setValueAtTime(0.0001, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.035, ctx.currentTime + 0.01)
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.11)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start()
      osc.stop(ctx.currentTime + 0.12)
    } catch {
      /* browsers without Web Audio simply stay silent */
    }
  }, [lines, errorSound])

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
    return filterTerminalLines(lines, { query, regex: re, levels, onlyMatching })
  }, [lines, levels, mode, onlyMatching, query, regexError])

  const units = useMemo(() => buildLogUnits(filtered), [filtered])
  /* A unit survives the log filter when it still has rows, or when the log
     query was found in its command line. The toolbar search (#24) then
     narrows those cells by the command that started them. */
  const matchedUnits = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return units.filter(
      (unit) =>
        unit.lines.length > 0 ||
        Boolean(unit.command) ||
        Boolean(needle && unit.command && unit.command.toLowerCase().includes(needle)),
    )
  }, [query, units])
  const visibleUnits = useMemo(
    () => filterLogUnits(matchedUnits, unitQuery),
    [matchedUnits, unitQuery],
  )
  const filterMatches = useMemo(
    () =>
      filterOpen
        ? filterHistoryAll
          ? filterHistory
          : matchFilterHistory(filterHistory, query)
        : [],
    [filterHistory, filterHistoryAll, filterOpen, query],
  )
  const visibleStaged = useMemo(
    () => filterStagedEntries(staging, stagingQuery),
    [staging, stagingQuery],
  )

  function capLines(next: LogLine[]): LogLine[] {
    const capped = capTerminalOutput(next, (line) => line.message)
    if (!capped.droppedBytes && !capped.alternateScreen) return capped.lines
    /* The bridge already caps at the native 128 KiB and delivers its own
       notice with this snapshot; don't add a second one for the renderer's
       4000-row safety trim. */
    if (capped.lines.some((line) => line.message.startsWith(TERMINAL_OUTPUT_DROP_PREFIX))) {
      droppedBytes.current = 0
      return capped.lines
    }
    droppedBytes.current += capped.droppedBytes
    const now = Date.now()
    const due = now - dropNoticeAt.current >= TERMINAL_OUTPUT_WARN_INTERVAL_MS
    if (!due && !capped.alternateScreen) return capped.lines
    const stamp = clock()
    lineId.current += 1
    const notice: LogLine = {
      id: `drop-${Date.now()}-${lineId.current}`,
      time: stamp,
      level: 'WARN',
      source: 'system',
      message: terminalOutputDropNotice(droppedBytes.current),
      raw: '',
      unitId: currentUnitId.current,
    }
    const extra: LogLine[] = []
    if (capped.alternateScreen) {
      lineId.current += 1
      extra.push({
        id: `resync-${Date.now()}-${lineId.current}`,
        time: stamp,
        level: 'WARN',
        source: 'system',
        message: TERMINAL_OUTPUT_RESYNC_NOTICE,
        raw: '',
        unitId: currentUnitId.current,
      })
    }
    droppedBytes.current = 0
    dropNoticeAt.current = now
    return [...capped.lines, notice, ...extra]
  }

  function appendSystem(text: string, level: LogLevel = 'INFO') {
    lineId.current += 1
    const line: LogLine = {
      id: `sys-${Date.now()}-${lineId.current}`,
      time: clock(),
      level,
      source: local ? 'local' : 'ssh',
      message: text,
      raw: text,
      unitId: currentUnitId.current,
    }
    setLines((prev) => capLines([...prev, line]))
  }

  function appendOutput(text: string, stderr: boolean) {
    const parts = text
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((part) => cleanShellText(part))
    if (parts.length && parts[parts.length - 1] === '') parts.pop()
    if (!parts.length) return
    const stamp = clock()
    const additions: LogLine[] = parts.map((part) => {
      lineId.current += 1
      const level = inferLevel(part, stderr)
      return {
        id: `out-${Date.now()}-${lineId.current}`,
        time: stamp,
        level,
        source: stderr ? 'stderr' : 'shell',
        message: part || ' ',
        raw: part,
        unitId: currentUnitId.current,
      }
    })
    setLines((prev) => capLines([...prev, ...additions]))
  }

  /**
   * Start a command unit (issue #12). The marker is stored in the same stream
   * so it survives filtering, copying and export, but the renderer draws it as
   * a compact unit header instead of a normal log row.
   */
  function beginUnit(command: string): string {
    unitSeq.current += 1
    const id = `unit-${Date.now()}-${unitSeq.current}`
    currentUnitId.current = id
    lineId.current += 1
    const marker: LogLine = {
      id: `mark-${Date.now()}-${lineId.current}`,
      time: clock(),
      level: 'INFO',
      source: 'prompt',
      message: command,
      raw: command,
      unitId: id,
      unitCommand: command,
    }
    setLines((prev) => capLines([...prev, marker]))
    return id
  }

  function finishUnit(id: string, exitCode: number | null) {
    setLines((prev) =>
      prev.map((line) =>
        line.unitId === id && line.unitCommand !== undefined ? { ...line, unitExit: exitCode } : line,
      ),
    )
  }

  /* A PTY shell prints its own prompt and echoes what is typed, so the live
     line under the cursor is kept as one line that is replaced as it grows
     and only becomes final when the newline arrives. */
  function appendShellChunk(lines: string[], tail: string) {
    const stamp = clock()
    /* Drop the echoed command only in the first completed line after it was
       submitted; the unit header is the canonical copy (#38). */
    let visibleLines = lines
    const echo = pendingEcho.current
    if (echo) {
      let settled = false
      visibleLines = []
      for (const rawLine of lines) {
        const text = cleanShellText(rawLine).trim()
        if (!settled && (!text || isCommandEcho(text, echo))) {
          if (text) settled = true
          continue
        }
        if (!settled) {
          settled = true
          pendingEcho.current = null
        }
        visibleLines.push(rawLine)
      }
      if (settled) pendingEcho.current = null
      else if (Date.now() - pendingEchoAt.current > 5000) pendingEcho.current = null
    }
    const additions: LogLine[] = visibleLines.map((rawLine) => {
      lineId.current += 1
      const text = cleanShellText(rawLine)
      return {
        id: `out-${Date.now()}-${lineId.current}`,
        time: stamp,
        level: inferLevel(text, false),
        source: 'shell',
        message: text || ' ',
        raw: text,
        ansi: rawLine,
        unitId: currentUnitId.current,
      }
    })
    if (
      isTelnet &&
      !telnetSshWarning.current &&
      additions.some((line) => looksLikeSshService(line.message) || looksLikeSshService(line.raw))
    ) {
      telnetSshWarning.current = true
      appendSystem(
        '这个端口返回的是 SSH 服务标识，不是 Telnet 登录提示；服务器随后会主动断开。请把连接类型改为 SSH/SFTP，或填写真正的 Telnet 端口（默认 23）。',
        'WARN',
      )
    }
    const live = cleanShellText(tail)
    if (
      !windowsHintShown.current &&
      additions.some((line) => WINDOWS_COMMAND_MISS.test(line.message))
    ) {
      windowsHintShown.current = true
      appendSystem(
        '这台主机运行 Windows：列目录用 dir，清屏用 cls，查看文件用 type，换盘符用 cd /d D:\\路径；ls、cat 是 Linux 命令。',
      )
    }
    setLines((prev) => {
      const kept = prev.filter((line) => line.id !== SHELL_LIVE_ID)
      const next = [...kept, ...additions]
      if (live) {
        next.push({
          id: SHELL_LIVE_ID,
          time: clock(),
          level: 'INFO',
          source: 'shell',
          message: live,
          raw: live,
          ansi: tail,
          unitId: currentUnitId.current,
        })
      }
      return capLines(next)
    })
  }

  const isTelnet = connection.type === 'Telnet'
  const hostLabel = local ? '本机' : connection.host
  const remotePort = resolveConnectionPort(connection.type, connection.port)

  useEffect(() => {
    let cancelled = false
    let online = false
    let heartbeat: number | null = null

    async function readChannel(seq: number, rev: number, timeout: number) {
      if (local) return backend.readLocalShell(sessionId, seq, rev, timeout)
      if (isTelnet) return backend.readTelnet(sessionId, seq, rev, timeout)
      return backend.readShell(sessionId, seq, rev, timeout)
    }

    async function pollChannel() {
      while (!cancelled) {
        try {
          const chunk = await readChannel(shellSeq.current, shellRev.current, 20000)
          if (cancelled) return
          shellRev.current = chunk.rev
          if (chunk.reset) {
            shellSeq.current = 0
            setLines((prev) => prev.filter((line) => line.source !== 'shell'))
            appendSystem('终端输出太多，已丢弃最早的部分。', 'WARN')
          }
          shellSeq.current = chunk.seq
          appendShellChunk(chunk.lines, chunk.tail)
          if (chunk.closed) {
            setShellMode(false)
            if (!announcedClosed.current) {
              announcedClosed.current = true
              onStatus('closed')
              appendSystem('会话已断开。双击标签页可以重新连接。', 'WARN')
            }
            return
          }
        } catch (error) {
          if (cancelled) return
          setShellMode(false)
          if (!announcedClosed.current) {
            announcedClosed.current = true
            onStatus('closed')
            appendSystem(`会话已断开：${errorText(error)}`, 'ERROR')
          }
          return
        }
      }
    }

    async function startChannel(start?: { seq: number; rev: number }) {
      shellSeq.current = start?.seq ?? 0
      shellRev.current = start?.rev ?? 0
      setShellMode(true)
      appendSystem(
        isTelnet
          ? 'Telnet 终端已就绪：登录提示会直接出现在这里，输入用户名和密码即可。'
          : local
            ? '交互终端已就绪：这是一个持续运行的本机 Shell，Ctrl+C 可以中断。'
            : '交互终端已就绪：cmd、xmake、python 等交互程序可以直接运行，Ctrl+C 可以中断。',
      )
      void pollChannel()
    }

    async function start() {
      onStatus('connecting')
      announcedClosed.current = false
      setConnectFailure(null)
      telnetSshWarning.current = false
      try {
        if (local) {
          const home = await backend.home()
          if (cancelled) return
          let shellName = ''
          let shellReady = false
          const size = measureTerminalSize(scrollRef.current)
          ptySize.current = size
          let shellSeqStart = 0
          let shellRevStart = 0
          if (localShellSupported()) {
            /* Issue #56: wait for the shell's own prompt before writing the
               probe. Writing immediately lost the marker on Windows ConPTY and
               a 4 s deadline turned a slow PowerShell into one-shot exec. */
            const probe = await probeLocalShell(
              {
                open: () => backend.openLocalShell(sessionId, size.cols, size.rows),
                read: (seq, rev, timeout) => backend.readLocalShell(sessionId, seq, rev, timeout),
                write: (data) => backend.writeLocalShell(sessionId, data),
                close: () => backend.closeLocalShell(sessionId),
              },
              { isCancelled: () => cancelled, clean: cleanShellText },
            )
            if (cancelled) return
            shellName = probe.shell
            if (probe.ready) {
              shellReady = true
              shellSeqStart = probe.seq
              shellRevStart = probe.rev
              /* Show the shell's own banner/prompt, but not the probe. */
              const visible = probe.lines.filter((line) => {
                const text = cleanShellText(line).trim()
                /* The prompt may be on the same line as the echoed probe
                   (`➜ ~ echo PTY_OK`), so drop that whole line too. */
                return (
                  text !== '' &&
                  text !== 'PTY_OK' &&
                  !(text.length <= 140 && text.endsWith('echo PTY_OK'))
                )
              })
              if (visible.length) {
                appendShellChunk(
                  visible,
                  cleanShellText(probe.tail).trim() === 'PTY_OK' ? '' : probe.tail,
                )
              }
            } else if (probe.reason === 'open-failed') {
              appendSystem(
                `本机 Shell 启动失败，已改为逐条执行：${probe.error || '未知错误'}`,
                'WARN',
              )
            } else if (probe.reason === 'silent') {
              backend.closeLocalShell(sessionId).catch(() => undefined)
              appendSystem(
                '本机 Shell 没有返回任何输出（可能仍在加载配置），已改为逐条执行命令；输出仍会显示在这里。',
                'WARN',
              )
            } else {
              appendSystem(
                '本机 Shell 显示了提示符，但没有响应测试命令，已改为逐条执行；可在设置里换一个本机 Shell 后重试。',
                'WARN',
              )
            }
          }
          if (cancelled) return
          setInfo({ fingerprint: '本机进程', banner: '本地 Shell', latency_ms: 0, home })
          setBooted(true)
          online = true
          onStatus('online')
          if (shellReady) {
            appendSystem(
              `本地 Shell 已就绪${shellName ? ` · ${shellName}` : ''} · 命令由本机 ${navigator.platform || '系统'} 执行`,
            )
            await startChannel({ seq: shellSeqStart, rev: shellRevStart })
          } else {
            appendSystem(`本地 Shell 已就绪 · 命令由本机 ${navigator.platform || '系统'} 逐条执行`)
          }
          return
        }

        if (isTelnet) {
          if (!telnetSupported()) {
            throw new Error('当前本地服务版本不支持 Telnet，请更新本地服务后重试。')
          }
          const size = measureTerminalSize(scrollRef.current)
          ptySize.current = size
          const result = await backend.telnetOpen(
            sessionId,
            connection.host,
            remotePort,
            size.cols,
            size.rows,
          )
          if (cancelled) return
          setInfo({
            fingerprint: 'Telnet（明文）',
            banner: result.banner || `Telnet ${connection.host}`,
            latency_ms: result.latency_ms || 0,
            home: '~',
          })
          setBooted(true)
          online = true
          onStatus('online')
          appendSystem(
            `已连接 Telnet ${connection.host}:${remotePort} · 明文传输，仅建议在可信网络使用`,
            'WARN',
          )
          await startChannel()
          return
        }

        if (!auth) {
          throw new Error('缺少登录凭据，请关闭标签页后重新连接。')
        }
        const size = measureTerminalSize(scrollRef.current)
        ptySize.current = size
        const result = await backend.connect({
          id: sessionId,
          host: connection.host,
          port: remotePort,
          username: connection.username,
          auth,
        })
        if (cancelled) return
        setInfo(result)
        setBooted(true)
        online = true
        onStatus('online')
        appendSystem(
          `已连接到 ${connection.host}:${remotePort} · ${result.banner || 'SSH'} · ${result.latency_ms}ms`,
        )
        appendSystem(`主机密钥指纹 ${result.fingerprint}`)

        /* Interactive programs need a real terminal. When the local service
           can open one, every line typed here goes to a persistent PTY shell,
           so cmd, xmake, python and y/n prompts keep working and output
           streams as it is produced. */
        if (!shellSupported()) {
          appendSystem('输入命令并按回车执行。')
          return
        }
        try {
          await backend.openShell(sessionId, size.cols, size.rows)
          if (cancelled) {
            backend.closeShell(sessionId).catch(() => undefined)
            return
          }
          await startChannel()
        } catch (error) {
          appendSystem(`交互终端不可用，已改为逐条执行：${errorText(error)}`, 'WARN')
        }
      } catch (error) {
        if (cancelled) return
        const message = errorText(error)
        if (/认证|authentication|permission denied|password|口令|凭据/i.test(message)) {
          onAuthFailed?.()
        }
        onStatus('closed')
        appendSystem(message, 'ERROR')
        setConnectFailure({ message, at: Date.now() })
      }
    }

    let missedChecks = 0
    async function checkAlive() {
      if (!online || cancelled) return
      try {
        const state = local
          ? { connected: true }
          : isTelnet
            ? await backend.telnetState(sessionId)
            : await backend.sessionState(sessionId)
        if (state.connected) {
          missedChecks = 0
          return
        }
        // Two misses in a row: one slow probe is not enough to call a working
        // session dead and offer a reconnect.
        missedChecks += 1
        if (missedChecks >= 2 && !cancelled && !announcedClosed.current) {
          announcedClosed.current = true
          setShellMode(false)
          onStatus('closed')
          appendSystem('连接已断开。双击标签页可以重新连接。', 'ERROR')
          setConnectFailure({ message: '连接已断开：健康检查连续两次没有收到响应。', at: Date.now() })
        }
      } catch {
        /* A transient poll failure is not itself proof the session died. */
      }
    }

    void start()
    heartbeat = window.setInterval(() => void checkAlive(), 5000)
    return () => {
      cancelled = true
      if (heartbeat !== null) window.clearInterval(heartbeat)
      if (local) {
        backend.closeLocalShell(sessionId).catch(() => undefined)
      } else if (isTelnet) {
        backend.closeTelnet(sessionId).catch(() => undefined)
      } else {
        backend.closeShell(sessionId).catch(() => undefined)
        backend.disconnect(sessionId).catch(() => undefined)
      }
    }
    // The tab owns this session for its whole lifetime; a reconnect remounts
    // the view with a new key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, connection.type])

  /* The shell and the log view must agree on the window size (issue #33).
     `shellMode` turns true once the PTY/shell exists; resizing then is safe. */
  useEffect(() => {
    if (!shellMode) return
    let timer: number | null = null
    const sync = () => {
      const next = measureTerminalSize(scrollRef.current)
      if (next.cols === ptySize.current.cols && next.rows === ptySize.current.rows) return
      ptySize.current = next
      const resize = local
        ? backend.resizeLocalShell
        : isTelnet
          ? backend.resizeTelnet
          : backend.resizeShell
      void resize(sessionId, next.cols, next.rows).catch(() => undefined)
    }
    const schedule = () => {
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(sync, 120)
    }
    sync()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    if (scrollRef.current) observer?.observe(scrollRef.current)
    window.addEventListener('resize', schedule)
    return () => {
      if (timer !== null) window.clearTimeout(timer)
      observer?.disconnect()
      window.removeEventListener('resize', schedule)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shellMode, isTelnet, local, sessionId])

  useEffect(() => {
    if (stickToBottom.current && !paused) {
      bottomRef.current?.scrollIntoView({ block: 'end' })
    }
  }, [filtered.length, status, paused])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  /* #57: once the session is ready, the command box is where typing belongs. */
  useEffect(() => {
    if (booted) focusInputSoon()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booted])

  /* Issue #57: when the window comes back (task switch, alt-tab) and nothing
     inside the app holds focus, put the caret back in the command box so the
     next keystroke is a command instead of a dead key. */
  useEffect(() => {
    function onWindowFocus() {
      if (document.activeElement === null || document.activeElement === document.body) {
        focusInputSoon()
      }
    }
    window.addEventListener('focus', onWindowFocus)
    return () => window.removeEventListener('focus', onWindowFocus)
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

  async function writeChannel(data: string) {
    if (local) return backend.writeLocalShell(sessionId, data)
    if (isTelnet) return backend.writeTelnet(sessionId, data)
    return backend.writeShell(sessionId, data)
  }

  async function runCommand(raw: string) {
    const checked = validateRemoteCommand(raw)
    const command = checked.value
    /* The native validator (0x2856310) trims, refuses empty input and accepts
       at most 0x10000 bytes. An interactive shell may legitimately send an
       empty line (to answer a prompt), so only the byte cap applies there. */
    if (!checked.ok && checked.bytes > REMOTE_COMMAND_MAX_BYTES) {
      const message = checked.error || ''
      onToast(message)
      appendSystem(message, 'ERROR')
      return
    }
    if (!shellMode && !checked.ok) {
      if (checked.bytes === 0) return
      const message = checked.error || ''
      onToast(message)
      appendSystem(message, 'ERROR')
      return
    }
    if (!booted) {
      onToast('连接尚未就绪')
      return
    }
    const now = new Date()
    const time = now.toLocaleTimeString('zh-CN', { hour12: false })
    if (shellMode) {
      setInput('')
      setSuggestDismissed(true)
      setShowTemplates(false)
      const unitId = command ? beginUnit(command) : ''
      pendingEcho.current = command || null
      pendingEchoAt.current = Date.now()
      try {
        await writeChannel(`${command}\r`)
        if (unitId) window.setTimeout(() => finishUnit(unitId, 0), 600)
        /* A one-letter line is usually an answer to a running program's
           question (xmake's y/n), not a command worth remembering. */
        if (command.length > 1) {
          onRecord({
            id: `h-${Date.now()}`,
            command,
            time,
            date: '今天',
            host: connection.host,
            exitCode: null,
            duration: '—',
          })
        }
      } catch (error) {
        appendSystem(errorText(error), 'ERROR')
      }
      focusInputSoon()
      return
    }
    if (running) return
    setInput('')
    setShowTemplates(false)
    setRunning(true)
    const unitId = beginUnit(command)
    try {
      const result = local
        ? await backend.localExec(command)
        : await backend.exec(sessionId, command)
      appendOutput(result.stdout, false)
      appendOutput(result.stderr, true)
      if (
        !local &&
        !windowsHintShown.current &&
        WINDOWS_COMMAND_MISS.test(result.stderr)
      ) {
        windowsHintShown.current = true
        appendSystem(
          '这台主机运行 Windows：列目录用 dir，清屏用 cls，查看文件用 type，换盘符用 cd /d D:\\路径；ls、cat 是 Linux 命令。',
        )
      }
      finishUnit(unitId, result.exit_code)
      onRecord({
        id: `h-${Date.now()}`,
        command,
        time,
        date: '今天',
        host: local ? 'localhost' : connection.host,
        exitCode: result.exit_code,
        duration: `${(result.duration_ms / 1000).toFixed(2)}s`,
      })
    } catch (error) {
      const message = errorText(error)
      appendOutput(message, true)
      finishUnit(unitId, -1)
      onRecord({
        id: `h-${Date.now()}`,
        command,
        time,
        date: '今天',
        host: local ? 'localhost' : connection.host,
        exitCode: -1,
        duration: '—',
      })
    } finally {
      setRunning(false)
      /* The one-shot path disables the box while the command runs, which
         drops its focus; give it back once the output is in (#57). */
      focusInputSoon()
    }
  }

  function submit() {
    setHistoryIndex(-1)
    void runCommand(input)
    focusInputSoon()
  }

  async function interrupt() {
    if (!shellMode) return
    try {
      await writeChannel('\u0003')
    } catch (error) {
      appendSystem(errorText(error), 'ERROR')
    }
    inputRef.current?.focus()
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

  function downloadText(name: string, content: string) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    URL.revokeObjectURL(url)
  }

  function stageUnit(unit: LogUnit) {
    const entry = createStagedEntry(unit, local ? '本机' : connection.host)
    onStagingChange([entry, ...staging].slice(0, STAGING_LIMIT))
    onToast(`已放入暂存区：${entry.title.slice(0, 40)}`)
  }

  function exportUnit(unit: LogUnit) {
    const name = `debuginssh-${connection.host}-${unit.time.replace(/[:.]/g, '-')}.log`
    downloadText(name, unitPlainText(unit))
    onToast('这一单元的输出已导出')
  }

  function exportStaged(entry: StagedEntry) {
    downloadText(`debuginssh-staged-${entry.id}.log`, entry.content)
    onToast(`已导出「${entry.title.slice(0, 30)}」`)
  }

  function exportAllStaged() {
    if (!staging.length) return
    const content = staging
      .map((entry) => `===== ${entry.title} · ${entry.host} · ${entry.time} =====\n${entry.content}`)
      .join('\n\n')
    downloadText(`debuginssh-staging-${new Date().toISOString().slice(0, 10)}.log`, content)
    onToast(`已导出暂存区 ${staging.length} 项`)
  }

  function copyUnit(unit: LogUnit) {
    navigator.clipboard?.writeText(unitPlainText(unit)).catch(() => undefined)
    onToast('这一单元已复制')
  }

  function openResult(key: string) {
    setOpenAnalysis((prev) => new Set(prev).add(key))
  }

  function closeResult(key: string) {
    setOpenAnalysis((prev) => {
      const next = new Set(prev)
      next.delete(key)
      return next
    })
  }

  /** Latest saved result for one unit in one mode. */
  /** A finished (or failed) result; a running one must not be offered as
      "查看结果" before it exists (issue #40). */
  function latestDoneAi(base: string, mode: AiAnalysisMode): [string, LiveAiResult] | null {
    const entry = latestAi(base, mode)
    return entry && entry[1].status !== 'running' ? entry : null
  }

  function latestAi(base: string, mode: AiAnalysisMode): [string, LiveAiResult] | null {
    let best: [string, LiveAiResult] | null = null
    for (const [key, value] of Object.entries(aiResults)) {
      if (value.unitKey !== base || value.mode !== mode) continue
      if (!best || value.at >= best[1].at) best = [key, value]
    }
    return best
  }

  function unitBase(unit: LogUnit): string {
    /* Unit ids are stable while output streams; a content hash would change
       with every new line and detach the saved result. The single session
       unit has the fixed id "session", so it is keyed by its content instead —
       otherwise tonight's analysis would reappear in tomorrow's session. */
    if (unit.id !== 'session') return unit.id
    return aiAnalysisKey('analyze', 'session', unitPlainText(unit), hostLabel)
  }

  async function analyze(
    id: string,
    prompt: string,
    successLabel: string,
    mode: AiAnalysisMode,
    unitKey: string,
    request?: string,
  ) {
    if (!ai.enabled) {
      onToast('请先在设置 → AI 分析里开启 DSH 无头模式')
      return
    }
    /* An older local helper has no /api/ai/analyze route. Check the health
       capability first so the person gets an upgrade instruction instead of
       the helper's raw "未知的接口" 404 (#22). */
    if (!aiSupported()) {
      setAiResults((prev) => ({
        ...prev,
        [id]: {
          status: 'error',
          text: STALE_SERVICE_MESSAGE,
          at: Date.now(),
          mode,
          unitKey,
          ...(request ? { prompt: request } : {}),
        },
      }))
      openResult(id)
      onToast('本地服务版本较旧，请更新后再试')
      return
    }
    setAiResults((prev) => ({
      ...prev,
      [id]: {
        status: 'running',
        text: '',
        at: Date.now(),
        mode,
        unitKey,
        ...(request ? { prompt: request } : {}),
      },
    }))
    openResult(id)
    try {
      const timeoutSeconds =
        mode === 'beautify' ? ai.beautifyTimeoutSeconds : ai.analyzeTimeoutSeconds
      const result = await backend.aiAnalyze(prompt, ai.command, timeoutSeconds)
      setAiResults((prev) => ({
        ...prev,
        [id]: {
          status: 'done',
          text: result.text,
          at: Date.now(),
          mode,
          unitKey,
          ...(request ? { prompt: request } : {}),
        },
      }))
      onToast(`${successLabel}已完成 · ${(result.duration_ms / 1000).toFixed(1)}s`)
    } catch (error) {
      const message = errorText(error)
      setAiResults((prev) => ({
        ...prev,
        [id]: {
          status: 'error',
          text: message,
          at: Date.now(),
          mode,
          unitKey,
          ...(request ? { prompt: request } : {}),
        },
      }))
      onToast(message)
    }
  }

  function analyzeUnit(unit: LogUnit, force = false) {
    setAiMenuUnit(null)
    setCollapsedUnits((prev) => {
      const next = new Set(prev)
      next.delete(unit.id)
      return next
    })
    const base = unitBase(unit)
    if (!force) {
      const saved = latestAi(base, 'analyze')
      if (saved) {
        openResult(saved[0])
        return
      }
    }
    let prompt = buildAiPrompt(unit, hostLabel)
    /* truncate_network_device_output (0x28566a0) keeps the last 64 KiB of a
       network-device transcript on a UTF-8 boundary; apply the same cut when a
       Telnet unit is handed to the AI. */
    if (isTelnet) {
      const output = truncateNetworkDeviceOutput(unitPlainText(unit))
      if (output.truncated) {
        prompt = buildAiPromptFromText(unit.command, output.text, hostLabel)
        onToast('网络设备输出超过 64 KiB，已只把最后 64 KiB 发给 AI')
      }
    }
    void analyze(base, prompt, 'AI 分析', 'analyze', base)
  }

  function openBeautify(unit: LogUnit) {
    setAiMenuUnit(null)
    const base = unitBase(unit)
    const saved = latestAi(base, 'beautify')
    if (saved) {
      openResult(saved[0])
      return
    }
    setBeautifyDialog({ unit, request: AI_BEAUTIFY_REQUEST_DEFAULT })
  }

  function startBeautify(unit: LogUnit, request: string) {
    const base = unitBase(unit)
    const content = unitPlainText(unit)
    const key = aiAnalysisKey('beautify', unit.command, content, hostLabel, request)
    setBeautifyDialog(null)
    setCollapsedUnits((prev) => {
      const next = new Set(prev)
      next.delete(unit.id)
      return next
    })
    void analyze(
      key,
      buildAiBeautifyPrompt(unit.command, content, hostLabel, request),
      '美化排版',
      'beautify',
      base,
      request,
    )
  }

  function analyzeStaged(entry: StagedEntry) {
    void analyze(
      `stage-${entry.id}`,
      buildAiPromptFromText(entry.command, entry.content, entry.host),
      '暂存区分析',
      'analyze',
      `stage-${entry.id}`,
    )
  }

  function analyzeFailure() {
    if (!connectFailure) return
    const base = aiAnalysisKey(
      'analyze',
      `连接失败 ${connection.type} ${connection.host}:${remotePort}`,
      connectFailure.message,
      hostLabel,
    )
    const saved = latestAi(base, 'analyze')
    if (saved) {
      openResult(saved[0])
      return
    }
    const log = lines
      .slice(-60)
      .map((line) => line.raw)
      .join('\n')
    void analyze(
      base,
      buildAiFailurePrompt({
        host: connection.host,
        port: remotePort,
        type: connection.type,
        username: connection.username,
        error: connectFailure.message,
        log,
      }),
      '失败原因分析',
      'analyze',
      base,
    )
  }

  /* Issue #58: selecting a tick only previews it. Jumping is reserved for
     Enter/Space, and it scrolls the log box itself — never scrollIntoView,
     which can also move an ancestor and make the whole page appear to jump. */
  function jumpToUnit(id: string) {
    setAiMenuUnit(null)
    setCollapsedUnits((prev) => {
      const next = new Set(prev)
      next.delete(id)
      return next
    })
    window.setTimeout(() => {
      const container = scrollRef.current
      if (!container) return
      const node = Array.from(container.querySelectorAll<HTMLElement>('[data-unit-id]')).find(
        (element) => element.dataset.unitId === id,
      )
      if (!node) return
      const offset =
        node.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop
      stickToBottom.current = false
      container.scrollTo({ top: Math.max(0, offset - 6), behavior: 'smooth' })
    }, 60)
  }

  function commitFilter(value = query) {
    const next = value.trim()
    if (next) setFilterHistory((prev) => pushFilterHistory(prev, next))
    setQuery(next)
    setFilterOpen(false)
    setFilterIndex(-1)
    setFilterHistoryAll(false)
  }

  type Suggestion = {
    id: string
    command: string
    kind: 'history' | 'template'
    meta: string
  }

  const suggestions = useMemo<Suggestion[]>(() => {
    const query = input.trim().toLowerCase()
    if (!query) return []
    const rank = (command: string) => {
      const value = command.toLowerCase()
      if (value.startsWith(query)) return 0
      if (value.includes(` ${query}`) || value.includes(`/${query}`) || value.includes(`-${query}`)) return 1
      return 2
    }
    const seen = new Set<string>()
    const historyMatches = history
      .filter((entry) => entry.command.toLowerCase().includes(query))
      .map((entry, index) => ({ entry, index, score: rank(entry.command) }))
      .sort((a, b) => a.score - b.score || a.index - b.index)
      .filter(({ entry }) => {
        const key = entry.command.trim().toLowerCase()
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .map(({ entry }) => ({
        id: entry.id,
        command: entry.command,
        kind: 'history' as const,
        meta: `${entry.host} · ${entry.exitCode === null ? '交互' : `exit ${entry.exitCode}`} · ${entry.time}`,
      }))
    const templateMatches = templates
      .filter((template) => template.command.toLowerCase().includes(query))
      .filter((template) => {
        const key = template.command.trim().toLowerCase()
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .map((template) => ({
        id: template.id,
        command: template.command,
        kind: 'template' as const,
        meta: `快捷命令 · ${template.name}`,
      }))
    return [...historyMatches.slice(0, 6), ...templateMatches.slice(0, 2)].slice(0, 8)
  }, [history, input, templates])

  useEffect(() => {
    setSuggestIndex(-1)
    setSuggestDismissed(false)
  }, [input])

  const suggestOpen =
    Boolean(input.trim()) &&
    !suggestDismissed &&
    suggestions.length > 0 &&
    booted &&
    !running &&
    historyIndex < 0
  const suggestActive = suggestIndex >= 0 && suggestIndex < suggestions.length

  function fillSuggestion(suggestion: Suggestion) {
    setInput(suggestion.command)
    setSuggestDismissed(true)
    setHistoryIndex(-1)
    inputRef.current?.focus()
  }

  /* ↑/↓ always walk the recorded commands, not only when the box is empty.
     The half-typed line is kept as a draft and comes back when ↓ passes the
     newest entry. */
  function stepHistory(direction: 1 | -1) {
    if (!history.length) return
    if (direction === 1) {
      if (historyIndex < 0) historyDraft.current = input
      const next = Math.min(historyIndex + 1, history.length - 1)
      setHistoryIndex(next)
      setInput(history[next].command)
      setSuggestDismissed(true)
    } else {
      if (historyIndex < 0) return
      const next = historyIndex - 1
      setHistoryIndex(next)
      setInput(next < 0 ? historyDraft.current : history[next].command)
      setSuggestDismissed(true)
    }
    inputRef.current?.focus()
    requestAnimationFrame(() => {
      const field = inputRef.current
      if (field) field.setSelectionRange(field.value.length, field.value.length)
    })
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
  const failureBase = connectFailure
    ? aiAnalysisKey(
        'analyze',
        `连接失败 ${connection.type} ${connection.host}:${remotePort}`,
        connectFailure.message,
        hostLabel,
      )
    : ''
  const failureEntry = failureBase ? latestAi(failureBase, 'analyze') : null

  if (status === 'connecting') {
    return (
      <div className="terminal-view">
        <div className="terminal-empty">
          <div className="term-spinner" />
          <div>
            {local
              ? '正在启动本地 Shell…'
              : `正在建立安全连接 · ${connection.username}@${connection.host}:${remotePort}`}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
            {local ? '准备本机命令执行环境' : '协商加密算法与主机密钥…'}
          </div>
        </div>
      </div>
    )
  }

  const historyPanel = showHistory ? (
    <aside
      className={`history-panel ${historyPinned ? 'pinned' : 'floating'}`}
      role="dialog"
      aria-label="命令历史"
    >
      <div className="history-head">
        <History size={15} />
        命令历史
        {historyPinned ? <span className="history-pin-chip">已固定</span> : null}
        <span className="history-head-count">
          最近 {Math.min(history.length, COMMAND_HISTORY_UI_LIMIT)} / {history.length} 条
        </span>
        <button
          type="button"
          className={`mini-btn history-pin ${historyPinned ? 'on' : ''}`}
          aria-label={historyPinned ? '取消固定在左侧' : '固定在左侧'}
          aria-pressed={historyPinned}
          title={historyPinned ? '取消固定在左侧' : '固定在左侧'}
          onClick={() => setHistoryPinned((value) => !value)}
        >
          <Pin size={13} />
        </button>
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
                    setSuggestDismissed(true)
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
                    <span
                      className={`exit-badge ${h.exitCode === null || h.exitCode === 0 ? '' : 'fail'}`}
                      title={h.exitCode === null ? '交互终端不单独上报退出码' : undefined}
                    >
                      {h.exitCode === null ? '交互' : `exit ${h.exitCode}`}
                    </span>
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
                        setSuggestDismissed(true)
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
  ) : null

  return (
    <div className="terminal-view">
      <header className="term-head">
        <div className="term-identity">
          <div className="term-name">
            <span className={`status-dot ${status === 'closed' ? 'offline' : 'online'}`} />
            {connection.name}
            <span className="term-chip" style={{ height: 20, fontSize: 10 }}>
              {local ? '本机' : connection.type === 'SSH/SFTP' ? 'SSH' : connection.type}
            </span>
          </div>
          <div className="term-host">
            {connection.username ? `${connection.username}@` : ''}
            {connection.host}:{remotePort} · {connection.type}
          </div>
        </div>
        <div className="term-head-spacer" />
        <span className="term-chip term-chip-quiet">UTF-8</span>
        <span className="term-chip term-chip-quiet">xterm-256color</span>
        <span className="term-chip" style={{ color: 'var(--success)' }}>
          {info ? `${info.latency_ms} ms` : '—'}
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
          title={paused ? '恢复自动滚动' : '暂停自动滚动'}
          aria-label={paused ? '恢复自动滚动' : '暂停自动滚动'}
          onClick={() => {
            setPaused(!paused)
            onToast(paused ? '已恢复自动滚动' : '已暂停自动滚动，输出仍会继续接收')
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
            onChange={(e) => {
              setQuery(e.target.value)
              setFilterOpen(true)
              setFilterIndex(-1)
              setFilterHistoryAll(false)
            }}
            onFocus={() => {
              setFilterOpen(true)
              setFilterHistoryAll(false)
            }}
            onBlur={() => window.setTimeout(() => setFilterOpen(false), 160)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setFilterOpen(true)
                if (filterMatches.length) {
                  setFilterIndex((index) => (index < 0 ? 0 : (index + 1) % filterMatches.length))
                }
                return
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault()
                setFilterOpen(true)
                if (filterMatches.length) {
                  setFilterIndex((index) =>
                    index < 0 ? filterMatches.length - 1 : (index - 1 + filterMatches.length) % filterMatches.length,
                  )
                }
                return
              }
              if (e.key === 'Enter') {
                e.preventDefault()
                commitFilter(filterIndex >= 0 ? filterMatches[filterIndex] : query)
                return
              }
              if (e.key === 'Escape') {
                setFilterOpen(false)
                setFilterIndex(-1)
              }
            }}
            placeholder={mode === 'regex' ? '按正则过滤日志，例如 error|timeout' : '按文本过滤日志输出…（↑↓ 选历史）'}
            aria-label="过滤终端输出"
            aria-autocomplete="list"
            aria-expanded={filterOpen && filterMatches.length > 0}
          />
          {query ? (
            <button type="button" className="mini-btn" aria-label="清空过滤" onClick={() => setQuery('')}>
              <X size={13} />
            </button>
          ) : null}
          <button
            type="button"
            className={`mini-btn filter-history-btn ${filterOpen ? 'on' : ''}`}
            aria-label="过滤历史"
            title="过滤历史（↑↓ 选择，Enter 应用）"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setFilterOpen(true)
              setFilterHistoryAll(true)
              setFilterIndex(-1)
            }}
          >
            <History size={13} />
          </button>
          {filterOpen && filterMatches.length > 0 ? (
            <div className="filter-history-pop" role="listbox" aria-label="过滤历史">
              <div className="filter-history-head">
                <History size={12} /> 最近的过滤
                <small>↑↓ 选择 · Enter 应用</small>
              </div>
              {filterMatches.map((item, index) => (
                <button
                  type="button"
                  role="option"
                  aria-selected={index === filterIndex}
                  key={`${item}-${index}`}
                  className={`filter-history-item ${index === filterIndex ? 'on' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseMove={() => setFilterIndex(index)}
                  onClick={() => commitFilter(item)}
                >
                  <span className="mono">{item}</span>
                </button>
              ))}
              {filterHistory.length ? (
                <button
                  type="button"
                  className="filter-history-clear"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setFilterHistory([])
                    setFilterOpen(false)
                  }}
                >
                  清空过滤历史
                </button>
              ) : null}
            </div>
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
        <button
          type="button"
          className={`filter-only ${onlyMatching ? 'on' : ''}`}
          aria-pressed={onlyMatching}
          aria-label="只显示匹配行"
          title="开启后，只在有匹配的命令单元里保留匹配行，隐藏该单元中不匹配的行"
          onClick={() => setOnlyMatching((value) => !value)}
        >
          <ListFilter size={13} />
          仅匹配行
        </button>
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

      <div className="unit-toolbar">
        <span className="unit-toolbar-count">
          <ChevronDown size={12} />{' '}
          {unitQuery ? `${visibleUnits.length} / ${matchedUnits.length} 个命令单元` : `${visibleUnits.length} 个命令单元`}
        </span>
        <button
          type="button"
          className="text-btn"
          onClick={() => setCollapsedUnits(new Set(visibleUnits.map((unit) => unit.id)))}
        >
          全部折叠
        </button>
        <button type="button" className="text-btn" onClick={() => setCollapsedUnits(new Set())}>
          全部展开
        </button>
        <div className="unit-search">
          <Search size={12} />
          <input
            value={unitQuery}
            onChange={(event) => setUnitQuery(event.target.value)}
            placeholder="搜索历史命令…"
            aria-label="搜索历史命令并筛选命令单元"
            data-testid="unit-command-search"
          />
          {unitQuery ? (
            <button
              type="button"
              className="unit-search-clear"
              aria-label="清除命令搜索"
              onClick={() => setUnitQuery('')}
            >
              <X size={11} />
            </button>
          ) : null}
        </div>
        <button
          type="button"
          className={`unit-staging-btn ${stagingOpen ? 'on' : ''}`}
          aria-expanded={stagingOpen}
          onClick={() => setStagingOpen((value) => !value)}
        >
          <Inbox size={13} /> 暂存区
          <b>{staging.length}</b>
        </button>
      </div>

      <div className={`terminal-main ${showHistory && historyPinned ? 'with-pinned' : ''}`}>
        {showHistory && historyPinned ? historyPanel : null}
        <div
          className="log-scroll"
          data-renderer={renderer}
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget
            stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
          }}
        >

          {visibleUnits.map((unit) => {
            const collapsed = collapsedUnits.has(unit.id)
            const base = unitBase(unit)
            const analysisEntry = latestAi(base, 'analyze')
            const beautifyEntry = latestAi(base, 'beautify')
            const runningEntry =
              analysisEntry?.[1].status === 'running'
                ? analysisEntry
                : beautifyEntry?.[1].status === 'running'
                  ? beautifyEntry
                  : null
            /* #45: a finished beautify result is applied in place, not shown as
               a second report underneath the text. */
            const beautifyKey =
              beautifyEntry &&
              beautifyEntry[1].status === 'done' &&
              openAnalysis.has(beautifyEntry[0])
                ? beautifyEntry[0]
                : null
            const beautified = beautifyKey
              ? validateBeautifiedHtml(beautifyEntry![1].text, unitPlainText(unit, false))
              : null
            const activeEntry = beautifyKey
              ? null
              : [analysisEntry, beautifyEntry]
                  .filter((entry): entry is [string, LiveAiResult] => Boolean(entry))
                  .find(([key]) => openAnalysis.has(key)) ?? runningEntry
            const meta = groupLogLines(unit.lines)
            const screenText = replayUnitScreen(unit, ptySize.current.cols)
            return (
              <section
                key={unit.id}
                className={`term-unit unit-${unit.status} level-${unit.level.toLowerCase()}`}
                data-testid="term-unit"
                data-unit-id={unit.id}
              >
                <header
                  className="term-unit-head"
                  onClick={() => {
                    const next = new Set(collapsedUnits)
                    if (next.has(unit.id)) next.delete(unit.id)
                    else next.add(unit.id)
                    setCollapsedUnits(next)
                  }}
                >
                  <button
                    type="button"
                    className="unit-toggle"
                    aria-expanded={!collapsed}
                    aria-label={collapsed ? '展开这个命令单元' : '折叠这个命令单元'}
                  >
                    {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  </button>
                  <code className="unit-command">
                    {unit.command ? <CommandText text={unit.command} /> : <span className="unit-session">会话开始</span>}
                  </code>
                  <span className="unit-meta">{unit.time}</span>
                  <span className={`unit-status ${unit.status}`}>{unitDurationLabel(unit)}</span>
                  <div className="unit-actions" onClick={(event) => event.stopPropagation()}>
                    <button
                      type="button"
                      className="mini-btn"
                      title="把这一单元放入暂存区"
                      aria-label="放入暂存区"
                      onClick={() => stageUnit(unit)}
                    >
                      <Inbox size={12} />
                    </button>
                    <button
                      type="button"
                      className="mini-btn"
                      title="导出这一单元"
                      aria-label="导出这个单元"
                      onClick={() => exportUnit(unit)}
                    >
                      <FileDown size={12} />
                    </button>
                    <button
                      type="button"
                      className="mini-btn"
                      title="复制这一单元"
                      aria-label="复制这个单元"
                      onClick={() => copyUnit(unit)}
                    >
                      <Copy size={12} />
                    </button>
                    <div className="ai-split">
                      <button
                        type="button"
                        className={`unit-ai-btn ${runningEntry?.[1].status ?? ''} ${
                          analysisEntry || beautifyEntry ? 'has-result' : ''
                        }`}
                        title={
                          ai.enabled
                            ? '用 DSH 无头模式分析，或把这段输出美化排版'
                            : '请先在设置里开启 AI 分析'
                        }
                        aria-haspopup="menu"
                        aria-expanded={aiMenuUnit?.id === unit.id}
                        onClick={(event) => {
                          if (aiMenuUnit?.id === unit.id) {
                            setAiMenuUnit(null)
                            return
                          }
                          const rect = event.currentTarget.getBoundingClientRect()
                          const width = 186
                          const height = analysisEntry ? 156 : 96
                          const left = Math.min(
                            Math.max(8, rect.right - width),
                            window.innerWidth - width - 8,
                          )
                          const top =
                            rect.bottom + 4 + height > window.innerHeight
                              ? Math.max(8, rect.top - height - 4)
                              : rect.bottom + 4
                          setAiMenuPos({ left: Math.max(8, left), top })
                          setAiMenuUnit(unit)
                        }}
                      >
                        {runningEntry ? <span className="ai-spinner" /> : <Bot size={12} />}
                        {runningEntry?.[1].mode === 'beautify'
                          ? '美化中'
                          : runningEntry
                            ? '分析中'
                            : 'AI 分析'}
                        <ChevronDown size={10} />
                      </button>
                    </div>
                  </div>
                </header>
                {!collapsed ? (
                  <div className="term-unit-body">
                    {beautifyKey ? (
                      <div className="unit-beautified" data-testid="unit-beautified">
                        <div className="beautified-bar">
                          <Wand2 size={12} />
                          <b>美化视图</b>
                          <span>只改变呈现方式，内容保持不变</span>
                          <button
                            type="button"
                            className="text-btn"
                            onClick={() => {
                              setBeautifyDialog({
                                unit,
                                request: beautifyEntry![1].prompt || AI_BEAUTIFY_REQUEST_DEFAULT,
                              })
                            }}
                          >
                            重新美化
                          </button>
                          <button
                            type="button"
                            className="text-btn"
                            onClick={() => {
                              navigator.clipboard?.writeText(beautifyEntry![1].text).catch(() => undefined)
                              onToast('美化结果已复制')
                            }}
                          >
                            复制
                          </button>
                          <button type="button" className="text-btn" onClick={() => closeResult(beautifyKey)}>
                            查看原文
                          </button>
                        </div>
                        {beautified?.ok ? (
                          <div
                            className="beautified-html"
                            data-testid="beautified-html"
                            dangerouslySetInnerHTML={{ __html: beautified.html }}
                          />
                        ) : (
                          <div className="beautified-fallback">
                            <div className="beautified-note">
                              {beautified?.reason || 'AI 没有返回可安全显示的排版结果。'}
                            </div>
                            <pre>{unitPlainText(unit, false) || '（没有内容）'}</pre>
                          </div>
                        )}
                      </div>
                    ) : screenText !== null ? (
                      <div className="unit-screen-wrap" data-testid="unit-screen">
                        <div className="unit-screen-note">全屏程序 · 已按最终画面刷新，不再追加重复行</div>
                        <pre className="unit-screen">{screenText || '（程序没有留下可显示的内容）'}</pre>
                      </div>
                    ) : unit.lines.map((line, index) => {
                      const isOpen = expanded.has(line.id)
                      const showMeta = meta[index]
                      return (
                        <div
                          key={line.id}
                          className={`log-line level-${line.level.toLowerCase()} ${showMeta ? '' : 'grouped'} ${
                            line.source === 'shell' && line.message.includes('$ ') ? 'log-command-line' : ''
                          }`}
                        >
                          <span className={`log-time ${showMeta ? '' : 'meta-hidden'}`} aria-hidden={!showMeta}>
                            {line.time}
                          </span>
                          <span
                            className={`log-level ${showMeta ? '' : 'meta-hidden'}`}
                            style={{ color: LOG_LEVEL_COLORS[line.level] }}
                            aria-hidden={!showMeta}
                          >
                            {line.level}
                          </span>
                          <span className={`log-source ${showMeta ? '' : 'meta-hidden'}`} aria-hidden={!showMeta}>
                            {line.source}
                          </span>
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
                    {screenText === null && unit.lines.length === 0 ? (
                      <div className="unit-empty">
                        {unit.command && !query
                          ? unit.id === currentUnitId.current && (shellMode || running)
                            ? '命令已发送，正在等待终端输出…'
                            : '命令已执行，没有输出。'
                          : '没有匹配这一过滤条件的输出'}
                      </div>
                    ) : null}
                    {activeEntry ? (
                      <AnalysisPanel
                        result={activeEntry[1]}
                        title={activeEntry[1].mode === 'beautify' ? 'DSH 美化' : 'DSH 分析'}
                        onClose={() => closeResult(activeEntry[0])}
                        onRetry={() => {
                          if (activeEntry[1].mode === 'beautify') {
                            setBeautifyDialog({
                              unit,
                              request: activeEntry[1].prompt || AI_BEAUTIFY_REQUEST_DEFAULT,
                            })
                          } else {
                            analyzeUnit(unit, true)
                          }
                        }}
                        onCopy={() => {
                          navigator.clipboard?.writeText(activeEntry[1].text).catch(() => undefined)
                          onToast(activeEntry[1].mode === 'beautify' ? '美化结果已复制' : '分析结果已复制')
                        }}
                      />
                    ) : null}
                  </div>
                ) : null}
              </section>
            )
          })}
          {visibleUnits.length === 0 && unitQuery && matchedUnits.length > 0 ? (
            <div className="terminal-empty" style={{ minHeight: 260 }}>
              <Search size={24} />
              <div>没有命令匹配「{unitQuery}」</div>
              <div style={{ fontSize: 11.5 }}>换一个关键词，或清除搜索查看全部命令单元</div>
              <button type="button" className="btn btn-ghost" style={{ height: 32 }} onClick={() => setUnitQuery('')}>
                清除命令搜索
              </button>
            </div>
          ) : visibleUnits.length === 0 && !regexError && levels.size === 0 ? (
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
          ) : visibleUnits.length === 0 && !regexError ? (
            <div className="terminal-empty" style={{ minHeight: 260 }}>
              <Filter size={24} />
              <div>没有匹配的日志行</div>
              <div style={{ fontSize: 11.5 }}>试试更短的关键词，或打开更多日志级别</div>
            </div>
          ) : null}
          {connectFailure ? (
            <section className="connect-failure" data-testid="connect-failure">
              <div className="connect-failure-head">
                <AlertTriangle size={14} /> 连接失败
              </div>
              <p>{connectFailure.message}</p>
              <div className="connect-failure-actions">
                <button
                  type="button"
                  className="btn btn-ghost tiny"
                  onClick={analyzeFailure}
                  disabled={!ai.enabled}
                  title={ai.enabled ? '用 DSH 无头模式分析失败日志' : '请先在设置里开启 AI 分析'}
                >
                  <Bot size={13} /> AI 分析失败原因
                </button>
                {onReconnect ? (
                  <button type="button" className="btn btn-primary tiny" onClick={onReconnect}>
                    重新连接
                  </button>
                ) : null}
              </div>
              {failureEntry && openAnalysis.has(failureEntry[0]) ? (
                <AnalysisPanel
                  result={failureEntry[1]}
                  title="失败原因分析"
                  onClose={() => closeResult(failureEntry[0])}
                  onRetry={analyzeFailure}
                  onCopy={() => {
                    navigator.clipboard?.writeText(failureEntry[1].text).catch(() => undefined)
                    onToast('分析结果已复制')
                  }}
                />
              ) : null}
            </section>
          ) : null}
          <div ref={bottomRef} />
        </div>

        {visibleUnits.length > 1 ? (
          <nav
            className="unit-timeline"
            aria-label="命令时间线：上下方向键选择，回车跳到对应命令"
            data-testid="unit-timeline"
            tabIndex={0}
            onKeyDown={(event) => {
              if (!visibleUnits.length) return
              const at = timelineIndex ?? (event.key === 'ArrowUp' ? 0 : visibleUnits.length - 1)
              let next = at
              if (event.key === 'ArrowDown') next = Math.min(visibleUnits.length - 1, at + 1)
              else if (event.key === 'ArrowUp') next = Math.max(0, at - 1)
              else if (event.key === 'Home') next = 0
              else if (event.key === 'End') next = visibleUnits.length - 1
              else if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                if (timelineIndex !== null && visibleUnits[timelineIndex]) {
                  jumpToUnit(visibleUnits[timelineIndex].id)
                }
                return
              } else return
              event.preventDefault()
              /* #58: arrows move the preview only; they must not scroll the
                 log out from under the person. */
              setTimelineIndex(next)
            }}
          >
            <div className="unit-timeline-rail" onMouseLeave={() => setTimelineHover(null)}>
              {visibleUnits.map((unit, index) => {
                const shown = timelineHover ?? timelineIndex
                return (
                  <button
                    type="button"
                    key={unit.id}
                    className={`unit-timeline-tick ${unit.status} ${shown === index ? 'selected' : ''}`}
                    aria-label={`第 ${index + 1} 个命令 · ${unit.time} · ${unit.command || '会话开始'}`}
                    aria-pressed={shown === index}
                    onMouseEnter={() => setTimelineHover(index)}
                    onFocus={() => setTimelineHover(index)}
                    onBlur={() => setTimelineHover(null)}
                    onClick={() => {
                      /* #58: click = select and show the command/time popover.
                         It used to jump to the unit as well, which scrolled the
                         log and looked like the whole interface moved up. */
                      setTimelineIndex(index)
                    }}
                    onDoubleClick={() => jumpToUnit(unit.id)}
                  >
                    <span />
                  </button>
                )
              })}
            </div>
            {(() => {
              const shown = timelineHover ?? timelineIndex
              if (shown === null || !visibleUnits[shown]) return null
              const unit = visibleUnits[shown]
              return (
                <div
                  className="unit-timeline-tip"
                  role="tooltip"
                  style={{ top: `${((shown + 0.5) / visibleUnits.length) * 100}%` }}
                >
                  <span className="unit-timeline-tip-time">{unit.time}</span>
                  <b>{unit.command || '会话开始'}</b>
                  <small>
                    {unit.status === 'failed'
                      ? '有错误'
                      : unit.status === 'running'
                        ? '执行中'
                        : `${unit.lines.length} 行`}
                  </small>
                </div>
              )
            })()}
          </nav>
        ) : null}

        {stagingOpen ? (
          <aside className="staging-panel" role="dialog" aria-label="暂存区">
            <div className="staging-head">
              <span>
                <Inbox size={14} /> 暂存区 <b>{staging.length}</b>
              </span>
              <div className="staging-head-actions">
                <button
                  type="button"
                  className="mini-btn"
                  title="导出暂存区全部内容"
                  aria-label="导出暂存区全部内容"
                  disabled={!staging.length}
                  onClick={exportAllStaged}
                >
                  <FileDown size={13} />
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  title="清空暂存区"
                  aria-label="清空暂存区"
                  disabled={!staging.length}
                  onClick={() => {
                    onStagingChange([])
                    onToast('暂存区已清空')
                  }}
                >
                  <Trash2 size={13} />
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  aria-label="关闭暂存区"
                  onClick={() => setStagingOpen(false)}
                >
                  <X size={13} />
                </button>
              </div>
            </div>
            <div className="staging-search">
              <Search size={13} />
              <input
                value={stagingQuery}
                onChange={(event) => setStagingQuery(event.target.value)}
                placeholder="搜索命令、主机或输出…"
                aria-label="搜索暂存区"
              />
              {stagingQuery ? (
                <button type="button" className="mini-btn" aria-label="清空暂存区搜索" onClick={() => setStagingQuery('')}>
                  <X size={12} />
                </button>
              ) : null}
            </div>
            <div className="staging-list">
              {visibleStaged.length === 0 ? (
                <div className="staging-empty">
                  <Inbox size={22} />
                  <div>{staging.length ? '没有匹配的暂存内容' : '还没有暂存内容'}</div>
                  <small>把鼠标移到命令单元上，点「放入暂存区」</small>
                </div>
              ) : (
                visibleStaged.map((entry) => {
                  const stageKey = `stage-${entry.id}`
                  const result = aiResults[stageKey]
                  const showAnalysis = Boolean(result && (openAnalysis.has(stageKey) || result.status === 'running'))
                  return (
                    <article className="staging-item" key={entry.id}>
                      <div className="staging-item-top">
                        <b title={entry.title}>{entry.title}</b>
                        <span className={`staging-level level-${entry.level.toLowerCase()}`}>{entry.level}</span>
                      </div>
                      <div className="staging-item-meta">
                        {entry.host || '本机'} · {entry.lineCount} 行 · {entry.time}
                      </div>
                      <pre className="staging-preview">{entry.content.slice(0, 360)}</pre>
                      <div className="staging-item-actions">
                        <button
                          type="button"
                          className="mini-btn"
                          title="复制"
                          aria-label="复制暂存内容"
                          onClick={() => {
                            navigator.clipboard?.writeText(entry.content).catch(() => undefined)
                            onToast('暂存内容已复制')
                          }}
                        >
                          <Copy size={12} />
                        </button>
                        <button
                          type="button"
                          className="mini-btn"
                          title="导出"
                          aria-label="导出暂存内容"
                          onClick={() => exportStaged(entry)}
                        >
                          <FileDown size={12} />
                        </button>
                        <button
                          type="button"
                          className={`unit-ai-btn ${result?.status ?? ''}`}
                          onClick={() => {
                            if (result?.status === 'done' || result?.status === 'error') {
                              if (openAnalysis.has(stageKey)) closeResult(stageKey)
                              else openResult(stageKey)
                            } else {
                              analyzeStaged(entry)
                            }
                          }}
                        >
                          {result?.status === 'running' ? <span className="ai-spinner" /> : <Bot size={12} />}
                          {result?.status === 'running'
                            ? '分析中'
                            : result?.status === 'done'
                              ? openAnalysis.has(stageKey)
                                ? '收起'
                                : '查看分析'
                              : result?.status === 'error'
                                ? '查看错误'
                                : 'AI 分析'}
                        </button>
                        <button
                          type="button"
                          className="mini-btn danger-text"
                          title="删除"
                          aria-label="删除暂存内容"
                          onClick={() => onStagingChange(staging.filter((item) => item.id !== entry.id))}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      {showAnalysis && result ? (
                        <AnalysisPanel
                          result={result}
                          title="DSH 分析"
                          onClose={() => closeResult(stageKey)}
                          onRetry={() => analyzeStaged(entry)}
                          onCopy={() => {
                            navigator.clipboard?.writeText(result.text).catch(() => undefined)
                            onToast('分析结果已复制')
                          }}
                        />
                      ) : null}
                    </article>
                  )
                })
              )}
            </div>
          </aside>
        ) : null}

        {status === 'closed' && onReconnect ? (
          <div className="term-reconnect-bar" role="status">
            <span>会话已断开，历史输出仍然保留。</span>
            <button type="button" className="btn btn-primary tiny" onClick={onReconnect}>
              重新连接
            </button>
          </div>
        ) : null}

        {showHistory && !historyPinned ? (
          <>
            <button
              type="button"
              className="history-dismiss"
              aria-label="关闭命令历史"
              onClick={() => setShowHistory(false)}
            />
            {historyPanel}
          </>
        ) : null}
      </div>

      <div className="command-bar" style={{ position: 'relative' }}>
        {shellMode ? null : (
          <span className="prompt">
            <span className="user">{connection.username}</span>@
            <span className="user">{connection.host}</span>:
            <span className="path">~</span>$
          </span>
        )}
        <div className="command-input">
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => {
              setInput(e.target.value)
              setSuggestDismissed(false)
              setHistoryIndex(-1)
            }}
            onKeyDown={(e) => {
              if (shellMode && e.ctrlKey && (e.key === 'c' || e.key === 'C')) {
                const selected = window.getSelection?.()?.toString()
                if (!selected) {
                  e.preventDefault()
                  void interrupt()
                  return
                }
              }
              if (suggestOpen) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setSuggestIndex((index) => (index < 0 ? 0 : (index + 1) % suggestions.length))
                  return
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setSuggestIndex((index) =>
                    index < 0 ? suggestions.length - 1 : (index - 1 + suggestions.length) % suggestions.length,
                  )
                  return
                }
                if (e.key === 'Tab') {
                  e.preventDefault()
                  fillSuggestion(suggestions[suggestActive ? suggestIndex : 0])
                  return
                }
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (suggestActive) {
                    const picked = suggestions[suggestIndex]
                    setSuggestDismissed(true)
                    void runCommand(picked.command)
                  } else {
                    submit()
                  }
                  return
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  setSuggestDismissed(true)
                  return
                }
              }
              if (e.key === 'Enter') submit()
              if (e.key === 'ArrowUp') {
                e.preventDefault()
                stepHistory(1)
                return
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                stepHistory(-1)
                return
              }
            }}
            aria-autocomplete="list"
            aria-expanded={suggestOpen}
            aria-controls={suggestOpen ? 'cmd-suggestions' : undefined}
            placeholder={
              status === 'closed'
                ? '会话已断开，双击标签页或点“重新连接”'
                : shellMode
                  ? '输入命令或回答提示，回车发送；Ctrl+C 中断…'
                  : running
                    ? '命令执行中，请稍候…'
                    : booted
                      ? '输入命令并回车，会自动记录到命令历史…'
                      : '连接尚未就绪…'
            }
            aria-label="命令输入"
            spellCheck={false}
            disabled={status === 'closed' || !booted || (!shellMode && running)}
          />
          <span className="hint">
            {shellMode ? 'Ctrl+C 中断 · ↑↓ 历史' : running ? '执行中…' : '↑↓ 历史'}
          </span>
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
        {shellMode ? (
          <button
            type="button"
            className="icon-btn"
            title="中断当前命令 (Ctrl+C)"
            aria-label="中断当前命令"
            onClick={() => void interrupt()}
          >
            <Square size={15} />
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-primary"
          style={{ height: 38 }}
          onClick={() => void submit()}
          disabled={!booted || (!shellMode && running) || !input.trim()}
        >
          <Send size={14} />
          {!shellMode && running ? '执行中' : '发送'}
        </button>

        {suggestOpen ? (
          <div className="cmd-suggest" id="cmd-suggestions" role="listbox" aria-label="匹配的历史命令">
            <div className="cmd-suggest-head">
              <Search size={13} />
              <b>匹配的历史命令</b>
              <span className="cmd-suggest-count">{suggestions.length} 条</span>
              <small>输入任意片段即可匹配</small>
            </div>
            <div className="cmd-suggest-list">
              {suggestions.map((suggestion, index) => (
                <button
                  type="button"
                  role="option"
                  aria-selected={index === suggestIndex}
                  key={`${suggestion.kind}-${suggestion.id}-${index}`}
                  className={`cmd-suggest-item ${index === suggestIndex ? 'on' : ''} ${suggestion.kind}`}
                  onMouseMove={() => setSuggestIndex(index)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => fillSuggestion(suggestion)}
                >
                  <span className="cmd-suggest-icon">
                    {suggestion.kind === 'history' ? <History size={14} /> : <Sparkles size={14} />}
                  </span>
                  <span className="cmd-suggest-main">
                    <code>
                      <MarkMatch text={suggestion.command} query={input.trim()} />
                    </code>
                    <small>{suggestion.meta}</small>
                  </span>
                  <span className="cmd-suggest-kind">{suggestion.kind === 'history' ? '历史' : '快捷'}</span>
                </button>
              ))}
            </div>
            <div className="cmd-suggest-foot">
              <span><ChevronUp size={11} /><ChevronDown size={11} /> 选择</span>
              <span><CornerDownLeft size={11} /> 执行</span>
              <span>Tab 填入</span>
              <span className="cmd-suggest-foot-right">Esc 关闭</span>
            </div>
          </div>
        ) : null}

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
        {aiMenuUnit && aiMenuPos
        ? createPortal(
            (() => {
              const base = unitBase(aiMenuUnit)
              const analysis = latestDoneAi(base, 'analyze')
              const beautify = latestDoneAi(base, 'beautify')
              const analysisRunning = latestAi(base, 'analyze')?.[1].status === 'running'
              const beautifyRunning = latestAi(base, 'beautify')?.[1].status === 'running'
              return (
                <div
                  className="ai-menu"
                  role="menu"
                  ref={setAiMenuRef}
                  style={{ position: 'fixed', left: aiMenuPos.left, top: aiMenuPos.top }}
                >
                  <div className="ai-menu-head">
                    <Bot size={12} /> DSH 无头模式
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={analysisRunning}
                    onClick={() => analyzeUnit(aiMenuUnit)}
                  >
                    <Bot size={13} />
                    {analysisRunning ? '正在分析…' : analysis ? '查看分析结果' : '分析这段输出'}
                  </button>
                  {analysisRunning ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const running = latestAi(base, 'analyze')
                        if (running) openResult(running[0])
                        setAiMenuUnit(null)
                      }}
                    >
                      <RotateCw size={13} /> 查看分析进度
                    </button>
                  ) : analysis ? (
                    <button type="button" role="menuitem" onClick={() => analyzeUnit(aiMenuUnit, true)}>
                      <RotateCw size={13} /> 重新分析
                    </button>
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={beautifyRunning}
                    onClick={() => openBeautify(aiMenuUnit)}
                  >
                    <Wand2 size={13} />
                    {beautifyRunning ? '正在美化…' : beautify ? '查看美化结果' : '美化排版…'}
                  </button>
                  {beautify ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setBeautifyDialog({
                          unit: aiMenuUnit,
                          request: beautify[1].prompt || AI_BEAUTIFY_REQUEST_DEFAULT,
                        })
                        setAiMenuUnit(null)
                      }}
                    >
                      <Wand2 size={13} /> 重新美化…
                    </button>
                  ) : null}
                </div>
              )
            })(),
            document.body,
          )
        : null}

      {beautifyDialog ? (
          <div
            className="overlay"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setBeautifyDialog(null)
            }}
          >
            <div className="beautify-dialog" role="dialog" aria-modal="true" aria-label="美化终端输出">
              <div className="beautify-head">
                <span>
                  <Wand2 size={15} /> 美化这段终端输出
                </span>
                <button
                  type="button"
                  className="mini-btn"
                  aria-label="关闭美化窗口"
                  onClick={() => setBeautifyDialog(null)}
                >
                  <X size={13} />
                </button>
              </div>
              <p className="beautify-note">
                AI 会把输出整理成带标题、表格、状态色和局部样式的 HTML，也可以画成内联 SVG 图表；原文会逐行保留。
              </p>
              <label className="beautify-field">
                <span>美化要求</span>
                <textarea
                  autoFocus
                  rows={5}
                  value={beautifyDialog.request}
                  onChange={(event) =>
                    setBeautifyDialog({ ...beautifyDialog, request: event.target.value })
                  }
                  placeholder="例如：用表格汇总关键指标，把错误单独列出，命令放进代码块"
                />
              </label>
              <div className="beautify-chips" aria-label="美化要求示例">
                {[
                  '用表格汇总关键数据，保留每一条日志',
                  '突出重点错误与警告，给出修复建议',
                  '按时间线整理，命令放进代码块',
                  '画一张 SVG 图表汇总关键指标，保留每一条日志',
                ].map((preset) => (
                  <button
                    type="button"
                    key={preset}
                    className="conn-chip"
                    onClick={() => setBeautifyDialog({ ...beautifyDialog, request: preset })}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <div className="beautify-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setBeautifyDialog(null)}>
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!ai.enabled}
                  onClick={() => startBeautify(beautifyDialog.unit, beautifyDialog.request)}
                >
                  <Wand2 size={14} /> 开始美化
                </button>
              </div>
              {!ai.enabled ? (
                <small className="beautify-disabled">请先在「设置 → AI 分析」里开启 DSH 无头模式。</small>
              ) : null}
            </div>
          </div>
      ) : null}
    </div>
  )
}
