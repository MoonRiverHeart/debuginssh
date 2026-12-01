import { decodeShellEscapes, hasScreenAddressing, renderTerminalLine, TerminalScreen } from './term.ts'
import type {
  AiAnalysisSettings,
  BackgroundSettings,
  ConnectionType,
  LogLevel,
  LogLine,
  StagedEntry,
} from './types'

/* ── Terminal line height (issue #11) ─────────────────────────────────────── */

/**
 * The original log rows are dense; the rebuild had too much vertical padding.
 * The default is the narrowest readable value, and the setting maps straight to
 * a CSS multiplier.
 */
export const TERMINAL_LINE_HEIGHT_DEFAULT = 1.12
export const TERMINAL_LINE_HEIGHT_MIN = 1
export const TERMINAL_LINE_HEIGHT_MAX = 2
export const TERMINAL_LINE_HEIGHT_PRESETS = [1.12, 1.25, 1.4, 1.6] as const

export function clampLineHeight(value: number): number {
  const finite = Number.isFinite(value) ? value : TERMINAL_LINE_HEIGHT_DEFAULT
  return Math.round(Math.min(TERMINAL_LINE_HEIGHT_MAX, Math.max(TERMINAL_LINE_HEIGHT_MIN, finite)) * 100) / 100
}

/* ── Page background (issue #16) ──────────────────────────────────────────── */

export const BACKGROUND_OPACITY_DEFAULT = 0.28
export const BACKGROUND_OPACITY_MIN = 0
export const BACKGROUND_OPACITY_MAX = 1
export const BACKGROUND_BLUR_DEFAULT = 6
export const BACKGROUND_BLUR_MAX = 40
/** Keep the saved data URL well inside the browser storage quota. */
export const BACKGROUND_MAX_DATA_URL = 3_500_000

export function clampBackgroundOpacity(value: number): number {
  const finite = Number.isFinite(value) ? value : BACKGROUND_OPACITY_DEFAULT
  return Math.round(Math.min(BACKGROUND_OPACITY_MAX, Math.max(BACKGROUND_OPACITY_MIN, finite)) * 100) / 100
}

export function clampBackgroundBlur(value: number): number {
  const finite = Number.isFinite(value) ? value : BACKGROUND_BLUR_DEFAULT
  return Math.round(Math.min(BACKGROUND_BLUR_MAX, Math.max(0, finite)))
}

export function normalizeBackground(input: unknown): BackgroundSettings {
  const raw = input && typeof input === 'object' ? (input as Partial<BackgroundSettings>) : {}
  const image =
    typeof raw.image === 'string' && raw.image.startsWith('data:image/') && raw.image.length <= BACKGROUND_MAX_DATA_URL
      ? raw.image
      : ''
  return {
    image,
    opacity: clampBackgroundOpacity(Number(raw.opacity)),
    blur: clampBackgroundBlur(Number(raw.blur)),
  }
}

/* ── Search/filter history (issue #18) ───────────────────────────────────── */

export const FILTER_HISTORY_LIMIT = 20

/** Newest first, trimmed, case-insensitively de-duplicated. */
export function pushFilterHistory(history: readonly string[], query: string): string[] {
  const value = query.trim()
  if (!value) return [...history].slice(0, FILTER_HISTORY_LIMIT)
  const next = [value, ...history.filter((item) => item.trim().toLowerCase() !== value.toLowerCase())]
  return next.slice(0, FILTER_HISTORY_LIMIT)
}

/** Matching history entries for the little dropdown under the filter box. */
export function matchFilterHistory(history: readonly string[], query: string): string[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return [...history].slice(0, FILTER_HISTORY_LIMIT)
  return history
    .filter((item) => item.toLowerCase().includes(needle))
    .slice(0, FILTER_HISTORY_LIMIT)
}

export function normalizeFilterHistory(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  const out: string[] = []
  for (const item of input) {
    if (typeof item !== 'string') continue
    const value = item.trim()
    if (!value || out.some((entry) => entry.toLowerCase() === value.toLowerCase())) continue
    out.push(value)
    if (out.length >= FILTER_HISTORY_LIMIT) break
  }
  return out
}

/* ── Command units, staging and AI input (issues #12 / #19) ──────────────── */

export type UnitStatus = 'running' | 'done' | 'failed'

export interface LogUnit {
  id: string
  command: string
  time: string
  lines: LogLine[]
  status: UnitStatus
  /** First line level, used for the unit's accent. */
  level: LogLevel
}

function unitLevel(lines: readonly LogLine[]): LogLevel {
  if (lines.some((line) => line.level === 'ERROR')) return 'ERROR'
  if (lines.some((line) => line.level === 'WARN')) return 'WARN'
  return 'INFO'
}

/**
 * Split the terminal stream into one unit per submitted command. Marker lines
 * (`unitCommand`) start a unit and are not rendered as an ordinary row; lines
 * before the first command form a synthetic "session" unit so connection
 * banners stay visible.
 */
export function buildLogUnits(lines: readonly LogLine[], runningUnitId?: string): LogUnit[] {
  const units: LogUnit[] = []
  let current: LogUnit | null = null
  for (const line of lines) {
    if (line.unitCommand !== undefined) {
      current = {
        id: line.unitId || line.id,
        command: line.unitCommand,
        time: line.time,
        lines: [],
        status: line.unitExit === null || line.unitExit === undefined ? 'done' : line.unitExit === 0 ? 'done' : 'failed',
        level: 'INFO',
      }
      if (line.unitExit !== null && line.unitExit !== undefined && line.unitExit !== 0) {
        current.status = 'failed'
      }
      units.push(current)
      continue
    }
    if (!current) {
      current = {
        id: 'session',
        command: '',
        time: line.time,
        lines: [],
        status: 'done',
        level: 'INFO',
      }
      units.push(current)
    }
    current.lines.push(line)
    current.level = unitLevel(current.lines)
    if (line.level === 'ERROR') current.status = 'failed'
  }
  if (runningUnitId) {
    const running = units.find((unit) => unit.id === runningUnitId)
    if (running && running.status !== 'failed') running.status = 'running'
  }
  return units
}

/**
 * Consecutive INFO lines share one time/level/source header. The rule only
 * fires for INFO of the same source; warnings and errors always keep their own
 * row so they cannot be mistaken for one event.
 */
export function groupLogLines(lines: readonly LogLine[]): boolean[] {
  let previous: LogLine | null = null
  return lines.map((line) => {
    const grouped =
      previous !== null &&
      line.level === 'INFO' &&
      previous.level === 'INFO' &&
      line.source === previous.source
    previous = line
    return !grouped
  })
}

/* ── Terminal text search (#46) ──────────────────────────────────────────── */

export interface TerminalLineFilter {
  query: string
  regex: RegExp | null
  levels: ReadonlySet<LogLevel>
  /** true = show only matching rows; false = keep the whole matching unit. */
  onlyMatching: boolean
}

function lineSearchText(line: LogLine): string {
  return `${line.message} ${line.source} ${line.raw} ${line.detail ?? ''}`
}

/**
 * Search is unit-aware: a query first decides which command units contain a
 * match, then either keeps every row of those units (default, so the matched
 * line has context) or keeps only the matching rows (#46, opt-in). Command
 * markers always survive because they are the unit headers.
 */
export function filterTerminalLines(
  lines: readonly LogLine[],
  { query, regex, levels, onlyMatching }: TerminalLineFilter,
): LogLine[] {
  const needle = query.trim()
  if (!needle) return lines.filter((line) => line.unitCommand !== undefined || levels.has(line.level))
  const matches = (line: LogLine) => Boolean(regex && regex.test(lineSearchText(line)))
  if (onlyMatching) {
    return lines.filter(
      (line) => line.unitCommand !== undefined || (levels.has(line.level) && matches(line)),
    )
  }
  const units = new Set<string>()
  for (const line of lines) {
    if (line.unitCommand !== undefined) {
      if (matches(line)) units.add(line.unitId || 'session')
      continue
    }
    if (levels.has(line.level) && matches(line)) units.add(line.unitId || 'session')
  }
  return lines.filter((line) => {
    if (line.unitCommand !== undefined) return true
    if (!levels.has(line.level)) return false
    return units.has(line.unitId || 'session')
  })
}

/* Issue #38: the PTY echoes the submitted command, and the unit header already
   shows that command. The first completed line after a submission is therefore
   the prompt + echo and is dropped. A prompt may be `➜ ~ `, `user@host:~$ ` or
   `C:\\Users\\me> `, so the test accepts a short prompt-like prefix. */
export function isCommandEcho(text: string, command: string): boolean {
  const value = text.trim()
  if (!value || !command) return false
  if (value === command) return true
  if (!value.endsWith(command)) return false
  const prefix = value.slice(0, -command.length).trim()
  if (!prefix || prefix.length > 120) return false
  return /[➜❯λ$#%>]|@/.test(prefix)
}

export function unitPlainText(unit: LogUnit, withHeader = true): string {
  /* A full-screen program (top/less/vi) has one final screen, not a pile of
     every repaint; export and copy should hand back that screen (#36). */
  let body: string
  if (unit.lines.some((line) => line.ansi && hasScreenAddressing(line.ansi))) {
    const screen = new TerminalScreen(120, 40)
    for (const line of unit.lines) if (line.ansi !== undefined) screen.feedLine(line.ansi)
    body = screen.snapshot()
  } else {
    body = unit.lines.map((line) => (line.detail ? `${line.raw}\n${line.detail}` : line.raw)).join('\n')
  }
  if (!withHeader) return body
  const header = unit.command ? `$ ${unit.command}` : `# ${unit.time} 会话`
  return body ? `${header}\n${body}` : header
}

export function unitDurationLabel(unit: LogUnit): string {
  if (unit.status === 'running') return '执行中'
  if (unit.status === 'failed') return '有错误'
  return `${unit.lines.length} 行`
}

/* ── Local shell startup (issue #56) ─────────────────────────────────────── */

/**
 * Windows ConPTY can lose input written before the shell has started, and a
 * PowerShell profile can take several seconds to paint its first prompt. The
 * old probe wrote `echo PTY_OK` immediately and gave up after 4 s, so a slow
 * but perfectly usable shell was reported as silent and downgraded to
 * one-command-at-a-time exec. The probe now:
 *   1. waits for the shell's first byte (its banner or prompt),
 *   2. only then sends the marker, twice if needed,
 *   3. keeps the shell only when the real marker comes back.
 */
export const LOCAL_SHELL_OUTPUT_TIMEOUT_MS = 10_000
export const LOCAL_SHELL_ANSWER_TIMEOUT_MS = 6_000
export const LOCAL_SHELL_PROBE_ATTEMPTS = 2
export const LOCAL_SHELL_PROBE_MARKER = 'PTY_OK'

export interface LocalShellProbeChunk {
  seq: number
  rev: number
  lines: string[]
  tail: string
  closed: boolean
}

export interface LocalShellProbeBackend {
  open: () => Promise<{ shell?: string }>
  read: (seq: number, rev: number, timeoutMs: number) => Promise<LocalShellProbeChunk>
  write: (data: string) => Promise<unknown>
  close: () => Promise<unknown>
}

export type LocalShellProbeReason = 'ready' | 'silent' | 'unresponsive' | 'cancelled' | 'open-failed'

export interface LocalShellProbeResult {
  ready: boolean
  reason: LocalShellProbeReason
  shell: string
  lines: string[]
  tail: string
  seq: number
  rev: number
  attempts: number
  error?: string
}

export interface LocalShellProbeOptions {
  outputTimeoutMs?: number
  answerTimeoutMs?: number
  attempts?: number
  isCancelled?: () => boolean
  clean?: (text: string) => string
  now?: () => number
  pause?: (ms: number) => Promise<void>
}

/** True only for the shell's own answer, never for the echoed command line. */
export function isLocalShellProbeAnswer(line: string): boolean {
  return line.trim() === LOCAL_SHELL_PROBE_MARKER
}

/**
 * Open one local shell and prove that it is a working two-way terminal.
 * A shell that never paints anything falls back immediately; one that paints
 * a prompt but cannot answer is retried once with a fresh process.
 */
export async function probeLocalShell(
  backend: LocalShellProbeBackend,
  options: LocalShellProbeOptions = {},
): Promise<LocalShellProbeResult> {
  const outputTimeout = options.outputTimeoutMs ?? LOCAL_SHELL_OUTPUT_TIMEOUT_MS
  const answerTimeout = options.answerTimeoutMs ?? LOCAL_SHELL_ANSWER_TIMEOUT_MS
  const attempts = Math.max(1, options.attempts ?? LOCAL_SHELL_PROBE_ATTEMPTS)
  const cancelled = options.isCancelled ?? (() => false)
  const clean = options.clean ?? ((text: string) => decodeShellEscapes(renderTerminalLine(text)))
  const now = options.now ?? (() => Date.now())
  const pause = options.pause ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const result: LocalShellProbeResult = {
    ready: false,
    reason: 'silent',
    shell: '',
    lines: [],
    tail: '',
    seq: 0,
    rev: 0,
    attempts: 0,
  }
  let lastReason: LocalShellProbeReason = 'silent'

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (cancelled()) return { ...result, reason: 'cancelled', attempts: attempt - 1 }
    result.attempts = attempt
    let shell = ''
    try {
      shell = (await backend.open()).shell ?? ''
    } catch (error) {
      result.error = error instanceof Error ? error.message : String(error)
      lastReason = 'open-failed'
      continue
    }
    lastReason = 'silent'
    result.shell = shell
    let seq = 0
    let rev = 0
    let lines: string[] = []
    let tail = ''
    let closed = false

    /* Phase 1: wait for the first output. Nothing is written yet, so ConPTY
       cannot swallow the marker while the shell is still booting. */
    const outputDeadline = now() + outputTimeout
    while (!cancelled() && now() < outputDeadline && !lines.length && !tail) {
      const remaining = outputDeadline - now()
      try {
        const chunk = await backend.read(seq, rev, Math.min(500, Math.max(50, remaining)))
        seq = chunk.seq
        rev = chunk.rev
        if (chunk.lines.length) lines = lines.concat(chunk.lines)
        if (chunk.tail) tail = chunk.tail
        closed = chunk.closed
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error)
        closed = true
      }
      if (closed) break
    }
    const sawOutput = lines.length > 0 || tail.length > 0
    if (!sawOutput || closed || cancelled()) {
      await backend.close().catch(() => undefined)
      if (cancelled()) return { ...result, reason: 'cancelled' }
      continue
    }

    /* Phase 2: the prompt is on screen, so the input path should be ready.
       One marker per shell; the outer loop opens a fresh process if this one
       stays mute. */
    lastReason = 'unresponsive'
    if (cancelled()) return { ...result, reason: 'cancelled' }
    await pause(80)
    try {
      await backend.write(`echo ${LOCAL_SHELL_PROBE_MARKER}\r`)
    } catch (error) {
      result.error = error instanceof Error ? error.message : String(error)
      await backend.close().catch(() => undefined)
      continue
    }
    const answerDeadline = now() + answerTimeout
    let answered = false
    while (!cancelled() && now() < answerDeadline) {
      const remaining = answerDeadline - now()
      try {
        const chunk = await backend.read(seq, rev, Math.min(500, Math.max(50, remaining)))
        seq = chunk.seq
        rev = chunk.rev
        if (chunk.lines.length) lines = lines.concat(chunk.lines)
        if (chunk.tail) tail = chunk.tail
        closed = chunk.closed
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error)
        closed = true
      }
      if (
        lines.some((line) => isLocalShellProbeAnswer(clean(line))) ||
        isLocalShellProbeAnswer(clean(tail))
      ) {
        answered = true
        break
      }
      if (closed) break
    }
    if (answered) {
      return { ...result, ready: true, reason: 'ready', lines, tail, seq, rev }
    }
    await backend.close().catch(() => undefined)
    if (cancelled()) return { ...result, reason: 'cancelled' }
  }
  return { ...result, reason: lastReason }
}

/* ── Staging area (issue #12) ────────────────────────────────────────────── */

export const STAGING_LIMIT = 80

export function createStagedEntry(unit: LogUnit, host: string, now = Date.now()): StagedEntry {
  return {
    id: `stage-${now}-${Math.random().toString(36).slice(2, 7)}`,
    title: unit.command || '会话片段',
    command: unit.command,
    host,
    time: unit.time,
    content: unitPlainText(unit),
    lineCount: unit.lines.length,
    level: unit.level,
    createdAt: now,
  }
}

export function normalizeStagedEntries(input: unknown): StagedEntry[] {
  if (!Array.isArray(input)) return []
  const out: StagedEntry[] = []
  for (const item of input) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Partial<StagedEntry>
    if (typeof raw.content !== 'string' || !raw.content) continue
    const level: LogLevel =
      raw.level === 'ERROR' || raw.level === 'WARN' || raw.level === 'DEBUG' || raw.level === 'TRACE'
        ? raw.level
        : 'INFO'
    out.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id : `stage-${out.length}`,
      title: typeof raw.title === 'string' && raw.title ? raw.title : '会话片段',
      command: typeof raw.command === 'string' ? raw.command : '',
      host: typeof raw.host === 'string' ? raw.host : '',
      time: typeof raw.time === 'string' ? raw.time : '',
      content: raw.content,
      lineCount: Number.isFinite(Number(raw.lineCount)) ? Math.max(0, Math.round(Number(raw.lineCount))) : 0,
      level,
      createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : 0,
    })
    if (out.length >= STAGING_LIMIT) break
  }
  return out
}

/* ── Connection authentication by type (#21) ──────────────────────────────── */

export type ConnectionAuthMode = 'ssh' | 'password' | 'none'

/**
 * Telnet logs in at its own prompt, so a profile must not collect SSH keys or
 * a stored password for it. FTP only has a username/password pair; SSH is the
 * only type that can use either a key or a password.
 */
export function connectionAuthMode(type: ConnectionType): ConnectionAuthMode {
  if (type === 'SSH/SFTP') return 'ssh'
  if (type === 'FTP') return 'password'
  return 'none'
}

/* ── Command-unit search (#24) ───────────────────────────────────────────── */

/**
 * Search the commands that started each terminal cell. Empty output cells are
 * kept when their command matches, because the command itself is the thing
 * being searched for.
 */
export function filterLogUnits(units: readonly LogUnit[], query: string): LogUnit[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return [...units]
  return units.filter((unit) => unit.command.toLowerCase().includes(needle))
}

/* ── Local-service version errors (#22) ──────────────────────────────────── */

export const STALE_SERVICE_MESSAGE =
  '本地服务版本较旧，不支持这个操作。请点右上角「一键启动服务」重新下载并启动最新版本。'

/**
 * An older companion answers an unknown route with the literal "未知的接口".
 * The page may be newer than the helper the person installed, so turn that
 * internal 404 into a sentence that says what to do.
 */
export function friendlyServiceError(message: string): string {
  return /未知的接口|unknown (?:api|endpoint|route)/i.test(message)
    ? STALE_SERVICE_MESSAGE
    : message
}

/* ── Staging search ──────────────────────────────────────────────────────── */

export function filterStagedEntries(entries: readonly StagedEntry[], query: string): StagedEntry[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return [...entries]
  return entries.filter(
    (entry) =>
      entry.title.toLowerCase().includes(needle) ||
      entry.command.toLowerCase().includes(needle) ||
      entry.host.toLowerCase().includes(needle) ||
      entry.content.toLowerCase().includes(needle),
  )
}

/* ── DSH headless analysis (issue #19) ───────────────────────────────────── */

export const AI_COMMAND_DEFAULT = 'dsh headless'
export const AI_TIMEOUT_DEFAULT = 180
export const AI_BEAUTIFY_TIMEOUT_DEFAULT = 300
export const AI_TIMEOUT_MIN = 20
export const AI_TIMEOUT_MAX = 900
export const AI_PROMPT_MAX_CHARS = 60_000

/** One 20–900 s AI timeout, or the fallback when the stored value is unusable. */
export function clampAiTimeout(value: unknown, fallback: number): number {
  const seconds = Number(value)
  if (!Number.isFinite(seconds)) return fallback
  return Math.round(Math.min(AI_TIMEOUT_MAX, Math.max(AI_TIMEOUT_MIN, seconds)))
}

export function normalizeAiSettings(input: unknown): AiAnalysisSettings {
  const raw =
    input && typeof input === 'object'
      ? (input as Partial<AiAnalysisSettings> & { timeoutSeconds?: unknown })
      : {}
  /* Older configs had one shared timeout; both modes inherit it until the
     person sets a separate value (#53). */
  const legacy = raw.timeoutSeconds
  return {
    enabled: raw.enabled === true,
    command:
      typeof raw.command === 'string' && raw.command.trim() ? raw.command.trim().slice(0, 300) : AI_COMMAND_DEFAULT,
    analyzeTimeoutSeconds: clampAiTimeout(
      raw.analyzeTimeoutSeconds ?? legacy,
      AI_TIMEOUT_DEFAULT,
    ),
    beautifyTimeoutSeconds: clampAiTimeout(
      raw.beautifyTimeoutSeconds ?? legacy,
      AI_BEAUTIFY_TIMEOUT_DEFAULT,
    ),
  }
}

/**
 * The last useful sentence of a Markdown answer (#54). The analysis panel
 * pins this line under the scrolling result so a long answer still shows its
 * conclusion without scrolling. Fenced code, table rows and headings are
 * skipped: they are not a conclusion.
 */
export function lastSentence(text: string, max = 220): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let fenced = false
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const raw = lines[index].trim()
    if (raw.startsWith('```')) {
      fenced = !fenced
      continue
    }
    if (fenced || !raw) continue
    if (/^\|/.test(raw) || /^[-*_]{3,}$/.test(raw) || /^#{1,6}\s/.test(raw)) continue
    const cleaned = raw
      .replace(/^>\s*/, '')
      .replace(/^[-*+]\s+/, '')
      .replace(/^\d+\.\s+/, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[*_`~]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!cleaned) continue
    const sentences = cleaned.match(/[^。！？.!?]+[。！？.!?]?/g) ?? [cleaned]
    const tail = (sentences[sentences.length - 1] || cleaned).trim()
    return tail.length > max ? `${tail.slice(0, max - 1)}…` : tail
  }
  return ''
}

export function buildAiPromptFromText(command: string, content: string, host: string): string {
  const body = content.slice(0, AI_PROMPT_MAX_CHARS)
  return [
    '你是一名资深运维工程师。请分析下面这段终端会话，用中文回答。',
    '请按以下结构输出：',
    '1. 一句话结论（是否正常）。',
    '2. 关键错误或异常（引用原文）。',
    '3. 最可能的原因。',
    '4. 可执行的排查/修复命令（按先后顺序）。',
    '只根据给定内容推理，不要编造不存在的日志。',
    '',
    `主机：${host || '本地'}`,
    command ? `命令：${command}` : '会话开始片段',
    '',
    '--- 终端输出 ---',
    body,
    '--- 终端输出结束 ---',
  ].join('\n')
}

export function buildAiPrompt(unit: LogUnit, host: string): string {
  return buildAiPromptFromText(unit.command, unitPlainText(unit), host)
}


/* ── Connection ports (issue #27) ───────────────────────────────────────── */
/**
 * A stored port of 0 means "use the protocol default". The native profile
 * rejects 0 at connect time, so the rebuild resolves it here instead of
 * silently rewriting what the person typed to 22 (which made the field
 * impossible to clear).
 */
export const DEFAULT_CONNECTION_PORTS: Record<ConnectionType, number> = {
  'SSH/SFTP': 22,
  Telnet: 23,
  FTP: 21,
}

export function normalizeStoredPort(value: unknown): number {
  const port = Math.round(Number(value))
  if (!Number.isFinite(port)) return 0
  return Math.min(65535, Math.max(0, port))
}

export function resolveConnectionPort(type: ConnectionType, port: unknown): number {
  const stored = normalizeStoredPort(port)
  return stored >= 1 ? stored : DEFAULT_CONNECTION_PORTS[type] ?? 22
}

/** Shown on cards and in the editor: 0 is labelled as the protocol default. */
export function connectionPortLabel(type: ConnectionType, port: unknown): string {
  const stored = normalizeStoredPort(port)
  return stored >= 1 ? String(stored) : `默认 ${DEFAULT_CONNECTION_PORTS[type] ?? 22}`
}

/* ── Saved AI results and Markdown beautify (issues #30–#32, #35) ───────── */

export const AI_BEAUTIFY_REQUEST_DEFAULT =
  '只调整呈现方式，内容一字不改：错误标红、警告标黄、成功标绿，关键数字和命令用等宽字体，可以加轻微悬停效果。'

export const AI_BEAUTIFY_PROMPT = [
  '你是终端排版师。请只改变下面终端输出的呈现方式，不要改变内容。',
  '硬性要求：',
  '1. 逐行保留原文：不新增总结、分析、建议、标题或原文没有的文字；不删行、不改字、不合并事实。',
  '2. 只输出一段安全的 HTML 片段，不要 ``` 代码围栏，不要 <script>、<iframe>、事件属性或外部链接。',
  '3. 可以用 div/span/table/code/mark 和内联 style 的颜色、字体、背景、边框、圆角、悬停过渡做出美观效果。',
  '4. 支持内联 <svg>：可用 viewBox、rect、circle、path、line、polyline、text、linearGradient；图表里的文字也必须是原文的一部分；不要 foreignObject、image、use 或外部 href。',
  '5. 需要成组样式时可以用一个 <style> 块写局部 class（不能有 @import、@media、url(...)、position 或脚本）；它会自动限定在这段输出内。',
  '6. 推荐 class：bh-card、bh-line、bh-error、bh-warn、bh-ok、bh-key、bh-value、bh-command；每一行原文都必须出现。',
  '7. 不要输出任何解释。',
  '',
  '用户额外要求：',
]

/** The AI beautify prompt: the person's request is appended verbatim. */
export function buildAiBeautifyPrompt(
  command: string,
  content: string,
  host: string,
  request: string,
): string {
  const body = content.slice(0, AI_PROMPT_MAX_CHARS)
  return [
    ...AI_BEAUTIFY_PROMPT,
    request.trim() || AI_BEAUTIFY_REQUEST_DEFAULT,
    '',
    `主机：${host || '本地'}`,
    command ? `命令：${command}` : '会话开始片段',
    '',
    '--- 终端输出 ---',
    body,
    '--- 终端输出结束 ---',
  ].join('\n')
}

/** A connection failure: the parameters plus the last lines of the log. */
export function buildAiFailurePrompt(input: {
  host: string
  port: number
  type: string
  username: string
  error: string
  log: string
}): string {
  return [
    '你是一名资深网络与 SSH 运维工程师。下面这次连接失败了，请用中文分析原因。',
    '请按以下结构输出 Markdown：',
    '1. **一句话结论**（最可能的失败原因）。',
    '2. 一个表格：`可能原因` / `判断依据` / `置信度`。',
    '3. 按先后顺序给出可执行的排查步骤与命令（用代码块）。',
    '4. 如果信息不足，明确说明还需要看哪一项输出。',
    '只根据给定内容推理，不要编造日志。',
    '',
    `连接类型：${input.type}`,
    `目标：${input.username || '(未填写用户名)'}@${input.host}:${input.port}`,
    '--- 失败信息 ---',
    input.error.slice(0, 4000),
    '--- 最近的终端日志 ---',
    input.log.slice(0, 20_000) || '(还没有输出)',
    '--- 结束 ---',
  ].join('\n')
}

export type AiAnalysisMode = 'analyze' | 'beautify'

export interface SavedAiAnalysis {
  status: 'done' | 'error'
  text: string
  at: number
  mode: AiAnalysisMode
  /** Stable identity of the command unit, so its saved result can be found again. */
  unitKey: string
  prompt?: string
}

export const AI_RECORD_LIMIT = 80

/** FNV-1a over the unit identity: keeps a saved result across reloads. */
export function aiAnalysisKey(
  mode: AiAnalysisMode,
  command: string,
  content: string,
  host: string,
  prompt = '',
): string {
  const input = `${mode}\u0000${host}\u0000${command}\u0000${prompt}\u0000${content.slice(0, 2000)}`
  let hash = 0x811c9dc5
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return `${mode}-${hash.toString(16).padStart(8, '0')}-${input.length}`
}

export function normalizeAiRecords(input: unknown): Record<string, SavedAiAnalysis> {
  if (!input || typeof input !== 'object') return {}
  const out: Record<string, SavedAiAnalysis> = {}
  const entries = Object.entries(input as Record<string, unknown>)
    .filter(([, value]) => value && typeof value === 'object')
    .map(([key, value]) => [key, value as Partial<SavedAiAnalysis>] as const)
    .sort((a, b) => Number(b[1].at) - Number(a[1].at))
  for (const [key, value] of entries) {
    if (out[key]) continue
    if (!key || typeof value.text !== 'string' || !value.text) continue
    if (value.status !== 'done' && value.status !== 'error') continue
    out[key] = {
      status: value.status,
      text: value.text.slice(0, 200_000),
      at: Number.isFinite(Number(value.at)) ? Number(value.at) : 0,
      mode: value.mode === 'beautify' ? 'beautify' : 'analyze',
      unitKey: typeof value.unitKey === 'string' ? value.unitKey.slice(0, 120) : '',
      ...(typeof value.prompt === 'string' && value.prompt ? { prompt: value.prompt.slice(0, 2000) } : {}),
    }
    if (Object.keys(out).length >= AI_RECORD_LIMIT) break
  }
  return out
}

/** Cap the live map before it is written to browser storage. */
export function retainAiRecords(
  records: Record<string, SavedAiAnalysis>,
): Record<string, SavedAiAnalysis> {
  const keys = Object.keys(records)
  if (keys.length <= AI_RECORD_LIMIT) return records
  const keep = keys
    .sort((a, b) => (records[b]?.at ?? 0) - (records[a]?.at ?? 0))
    .slice(0, AI_RECORD_LIMIT)
  const out: Record<string, SavedAiAnalysis> = {}
  for (const key of keep) out[key] = records[key]
  return out
}


/** An SSH daemon's greeting seen in a Telnet session (issue #28). */
export function looksLikeSshService(text: string): boolean {
  return /^\s*SSH-\d/i.test(text) || /Invalid SSH identification string/i.test(text)
}
