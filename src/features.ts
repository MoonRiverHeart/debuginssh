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
  return /未知的接口|unknown (?:api|endpoint|route)|not found/i.test(message)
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
