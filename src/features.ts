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

export function unitPlainText(unit: LogUnit, withHeader = true): string {
  const body = unit.lines.map((line) => (line.detail ? `${line.raw}\n${line.detail}` : line.raw)).join('\n')
  if (!withHeader) return body
  const header = unit.command ? `$ ${unit.command}` : `# ${unit.time} 会话`
  return body ? `${header}\n${body}` : header
}

export function unitDurationLabel(unit: LogUnit): string {
  if (unit.status === 'running') return '执行中'
  if (unit.status === 'failed') return '有错误'
  return `${unit.lines.length} 行`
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
export const AI_TIMEOUT_MIN = 20
export const AI_TIMEOUT_MAX = 900
export const AI_PROMPT_MAX_CHARS = 60_000

export function normalizeAiSettings(input: unknown): AiAnalysisSettings {
  const raw = input && typeof input === 'object' ? (input as Partial<AiAnalysisSettings>) : {}
  const timeout = Number(raw.timeoutSeconds)
  return {
    enabled: raw.enabled === true,
    command:
      typeof raw.command === 'string' && raw.command.trim() ? raw.command.trim().slice(0, 300) : AI_COMMAND_DEFAULT,
    timeoutSeconds: Number.isFinite(timeout)
      ? Math.round(Math.min(AI_TIMEOUT_MAX, Math.max(AI_TIMEOUT_MIN, timeout)))
      : AI_TIMEOUT_DEFAULT,
  }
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
  '用表格汇总关键数据，标出错误和警告，保留原文的每一条信息，命令用代码块。'

export const AI_BEAUTIFY_PROMPT = [
  '你是资深终端排版编辑。请把下面的终端输出整理成一份美观、易读的 Markdown 报告。',
  '硬性要求：',
  '1. 尽量保留原文的全部信息与顺序，不要编造、不要删掉日志行；长输出放进带语言标记的代码块。',
  '2. 使用 Markdown 标题分段，至少要有一个表格来汇总关键数据、错误或指标。',
  '3. 用 ❌、⚠️、✅ 标出错误、警告和成功；关键数字、路径、命令用行内代码 `...`。',
  '4. 只输出 Markdown，不要输出 HTML，也不要解释你在做什么。',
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
