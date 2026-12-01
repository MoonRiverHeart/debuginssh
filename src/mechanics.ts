/**
 * Real limits and defaults taken from the original FileTerm executable
 * (/bin/fileterm, sha256 d719a114…b32820) by decompiling the native functions
 * listed in app/MECHANICS.md. Every constant below is traced to a function
 * address; this file is the single place the UI reads them from, so the rebuilt
 * screens follow the original's rules instead of invented demo numbers.
 */

/* ── Command history ──────────────────────────────────────────────────────── */

/** command-history.json keeps at most this many entries (0x1f4 in 0x19ede90). */
export const COMMAND_HISTORY_LIMIT = 500
/** The terminal dock only renders the newest 40 (renderer HISTORY_LIMIT). */
export const COMMAND_HISTORY_UI_LIMIT = 40
export const COMMAND_HISTORY_FILE = 'command-history.json'

/* ── Transfer journal ─────────────────────────────────────────────────────── */

/** The journal prunes at 201 tasks and settles at 200 (0xc8 in 0x1a04e00). */
export const TRANSFER_HISTORY_LIMIT = 200
export const TRANSFER_HISTORY_PRUNE_AT = 201

/* ── SSH keepalive (0x19cb650) ────────────────────────────────────────────── */

export const KEEPALIVE_DEFAULT_ENABLED = true
export const KEEPALIVE_INTERVAL_DEFAULT = 30
export const KEEPALIVE_INTERVAL_MIN = 5
export const KEEPALIVE_INTERVAL_MAX = 3600
export const KEEPALIVE_MAX_MISSES_DEFAULT = 3
export const KEEPALIVE_MAX_MISSES_MIN = 1
export const KEEPALIVE_MAX_MISSES_MAX = 32

/* ── SSH reconnect and backoff (0x19c4070 / 0x19c4260) ────────────────────── */

/** The profile default is the literal string "none" (0x19de160). */
export const RECONNECT_MODE_DEFAULT = 'none' as const
/** initialDelayMs defaults to 2 s when the profile has no value. */
export const RECONNECT_INITIAL_DELAY_DEFAULT_MS = 2_000
/** Accepted range for initialDelayMs: max(value, 250) then min(…, 300000). */
export const RECONNECT_INITIAL_DELAY_MIN_MS = 250
export const RECONNECT_INITIAL_DELAY_MAX_MS = 300_000
/** maxDelayMs is capped at 300000 ms and never below the initial delay. */
export const RECONNECT_MAX_DELAY_CEILING_MS = 300_000
/** With no maxDelayMs in the profile the original floors it at 30 s. */
export const RECONNECT_MAX_DELAY_FLOOR_MS = 30_000
/** delay_for_attempt caps the doubling exponent at 2^8 = 256. */
export const RECONNECT_BACKOFF_EXPONENT_CAP = 8
/** UI-only ceiling so the attempt field cannot be driven to u32 extremes. */
export const RECONNECT_ATTEMPTS_UI_MAX = 99

/* ── Endpoint validation (0x1a0fd30) ──────────────────────────────────────── */

/** port_from_profile accepts 1..=65535; anything else is an error. */
export const PORT_MIN = 1
export const PORT_MAX = 65535

/* ── Resource monitoring (0x19f13d0 / 0x19f1d60 / 0x19ed450) ─────────────── */

/**
 * `SshConnectionDefaults::default` at 0x1a1ed70 stores:
 *   0x1a1ef66  mov qword ptr [rbx+0x60], 1        ; intervalSeconds
 *   0x1a1efb1  mov dword ptr [rbx+0x68], 0x10100  ; 00 01 01
 * and `resolve_profile_with_connection_defaults` at 0x19f1e90 reads those same
 * offsets for `resourceMonitoringIntervalSeconds` (u64), `useEmptyPassword`,
 * `enableExecChannel` and `enableResourceMonitoring`. So the defaults are:
 * interval 1 second, empty password off, exec channel on, monitoring on.
 */
export const MONITORING_DEFAULT_ENABLED = true
export const MONITORING_DEFAULT_INTERVAL_SECONDS = 1
export const MONITORING_DEFAULT_EXEC_CHANNEL = true
export const MONITORING_DEFAULT_USE_EMPTY_PASSWORD = false

/**
 * `default_resource_monitoring_metrics` at 0x19f13d0 builds a 7-entry list,
 * in this exact order. The strings resolve from .rodata:
 * "load" 0x3fbe98, "cpu" 0x13fc799, "memory" 0x13fc79c, "swap" 0x3fc6c8,
 * "disk" 0x3fed60, "processes" 0x13fc7a2, "network" 0x13fc7ab.
 */
export const MONITORING_DEFAULT_METRICS = [
  'load',
  'cpu',
  'memory',
  'swap',
  'disk',
  'processes',
  'network',
] as const

/**
 * `default_resource_monitoring_metric_order` at 0x19f1d60 builds the full
 * 11-entry order: the 7 above plus "gpu" 0x13fc7e6, "gpuMemory" 0x13fc7e9,
 * "gpuTemp" 0x13fc7f2 and "gpuPower" 0x3f9200, placed between disk and
 * processes. GPU metrics are in the order but not enabled by default.
 */
export const MONITORING_METRIC_ORDER = [
  'load',
  'cpu',
  'memory',
  'swap',
  'disk',
  'gpu',
  'gpuMemory',
  'gpuTemp',
  'gpuPower',
  'processes',
  'network',
] as const

export type MonitoringMetric = (typeof MONITORING_METRIC_ORDER)[number]

/** Display names only; the ids are the native strings above. */
export const MONITORING_METRIC_LABELS: Record<MonitoringMetric, string> = {
  load: '负载',
  cpu: 'CPU',
  memory: '内存',
  swap: '交换',
  disk: '磁盘',
  gpu: 'GPU',
  gpuMemory: '显存',
  gpuTemp: 'GPU 温度',
  gpuPower: 'GPU 功耗',
  processes: '进程',
  network: '网络',
}

export interface MonitoringSettings {
  enabled: boolean
  intervalSeconds: number
  metrics: string[]
}

/** The default 7-item selection, in the native order. */
export function defaultMonitoringSettings(): MonitoringSettings {
  return {
    enabled: MONITORING_DEFAULT_ENABLED,
    intervalSeconds: MONITORING_DEFAULT_INTERVAL_SECONDS,
    metrics: [...MONITORING_DEFAULT_METRICS],
  }
}

/**
 * Keep only known metric ids, deduplicated, in the native display order. The
 * native order is fixed, so a user's click order never changes it.
 */
export function normalizeMonitoringMetrics(metrics: readonly string[]): string[] {
  const known = new Set<string>(MONITORING_METRIC_ORDER)
  const selected = new Set(metrics.filter((metric) => known.has(metric)))
  return MONITORING_METRIC_ORDER.filter((metric) => selected.has(metric))
}

/** A missing interval reads as the native 1-second default. */
export function normalizeMonitoringInterval(value: number): number {
  const seconds = Math.round(finiteOr(value, MONITORING_DEFAULT_INTERVAL_SECONDS))
  return seconds >= 1 ? seconds : MONITORING_DEFAULT_INTERVAL_SECONDS
}

export interface MonitoringProfileLike {
  type: string
  deviceMode?: string
  enableExecChannel?: boolean
  enableResourceMonitoring?: boolean
}

/**
 * Mirrors `monitoring_enabled_for_profile` at 0x19ed450:
 *   0x19ed47e  type must be the 3-byte string "ssh", else false;
 *   0x19ed4c1  deviceMode == "network-device" (14 bytes) -> false;
 *   0x19ed500  enableExecChannel present and false -> false;
 *   0x19ed52a  otherwise return enableResourceMonitoring, defaulting to true.
 */
export function monitoringEnabledForProfile(profile: MonitoringProfileLike): boolean {
  if (profile.type !== 'ssh') return false
  if (profile.deviceMode === 'network-device') return false
  if (profile.enableExecChannel === false) return false
  return profile.enableResourceMonitoring !== false
}

/* ── SSH routes and jump hosts (0x2789ca0) ────────────────────────────────── */

/**
 * At most 8 Jump Hosts. `resolve_route_into` at 0x2789ca0 rejects a route whose
 * hop vector already holds more than 8 entries
 * (`0x278a221  cmp qword ptr [rax+0x10], 8` / `jbe`) and rejects a push that
 * would land at index 8 or beyond (`0x278a4dc  cmp r12, 7` / `jg`). The error
 * text "SSH route supports at most … Jump Hosts" lives at 0x3d4961.
 */
export const MAX_JUMP_HOSTS = 8

/** Split the jump-host field on commas and whitespace, dropping empties. */
export function parseJumpHosts(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
}

/**
 * Mirrors `parse_jump_spec` at 0x2789500: an optional `ssh://` prefix, an
 * optional `user@` part, then either `host[:port]` or `[ipv6][:port]`.
 * `parse_port` at 0x2786770 trims, rejects a leading `+`/`-`, and parses a
 * decimal that must fit a u16. Returns null when the spec is not accepted.
 */
export function normalizeJumpHost(spec: string): string | null {
  let value = spec.trim()
  if (!value) return null
  if (value.toLowerCase().startsWith('ssh://')) value = value.slice(6)
  const at = value.lastIndexOf('@')
  if (at >= 0) {
    const user = value.slice(0, at)
    value = value.slice(at + 1)
    if (!user || /\s/.test(user)) return null
  }
  let host = value
  let portText: string | null = null
  if (value.startsWith('[')) {
    const close = value.indexOf(']')
    if (close < 1) return null
    host = value.slice(1, close)
    const rest = value.slice(close + 1)
    if (rest) {
      if (!rest.startsWith(':')) return null
      portText = rest.slice(1)
    }
  } else {
    const colon = value.lastIndexOf(':')
    if (colon >= 0) {
      if (value.indexOf(':') !== colon) return null // bare IPv6 needs brackets
      host = value.slice(0, colon)
      portText = value.slice(colon + 1)
    }
  }
  if (!host || /[\s/]/.test(host)) return null
  if (portText !== null) {
    if (!/^\d{1,5}$/.test(portText)) return null
    const port = Number(portText)
    if (port < 0 || port > 65535) return null
    return `${value.slice(0, value.length - portText.length)}${port}`
  }
  return value
}

/* ── Proxy usage guard (0x2965250, message 0x3ccbbc) ──────────────────────── */

/** How many saved connections still point at this proxy (proxy_usage_info). */
export function proxyUsageCount(
  connections: readonly { proxyId?: string }[],
  proxyId: string,
): number {
  return connections.filter((connection) => connection.proxyId === proxyId).length
}

/**
 * The native refusal at 0x3ccbbc: "该代理正在被以下 N 个连接使用，请先解绑再删除；".
 * A proxy that is still referenced cannot be deleted.
 */
export function proxyInUseMessage(count: number): string {
  return `该代理正在被以下 ${count} 个连接使用，请先解绑再删除；`
}

/* ── Interface preferences ────────────────────────────────────────────────── */

export const UI_ZOOM_DEFAULT = 100
export const UI_ZOOM_MIN = 80
export const UI_ZOOM_MAX = 200
export const UI_ZOOM_STEP = 5

export const TERMINAL_FONT_DEFAULT = 12
export const TERMINAL_FONT_MIN = 8
export const TERMINAL_FONT_MAX = 28

/**
 * `app_get_ui_preferences` at 0x19da500 writes the 64-bit constant
 * 0x101019000000064 at +0x758: u32 zoom = 100, then u16 = 0x190 (400).
 * `normalize_ui_preferences` at 0x19e3d90 accepts only 0x190 / 0x1f4 / 0x258
 * (400 / 500 / 600) for that field and otherwise rewrites it to 0x190. The
 * field is `terminalFontWeight` from the UiPreferences schema, so the rebuild
 * exposes exactly those three CSS font weights and defaults to 400.
 */
export const TERMINAL_FONT_WEIGHT_DEFAULT = 400
export const TERMINAL_FONT_WEIGHTS = [400, 500, 600] as const

/* ── Diagnostics / update preferences (UiPreferences +0x75e..+0x76a) ─────── */

/**
 * Defaults written by `app_get_ui_preferences` at 0x19da500: the 64-bit store
 * 0x101019000000064 at +0x758 ends in two 1 bytes at +0x75e/+0x75f
 * (basicLoggingEnabled, autoCheckUpdates), and `mov byte [r12+0x760], 1`
 * enables the macOS menu-bar icon. The key order comes from the serializer
 * 0x198a390: "diagnosticLogCategories" (BTreeMap at +0x740),
 * "basicLoggingEnabled" (+0x75e), "diagnosticLogDefaultsVersion" (+0x76a),
 * "autoCheckUpdates" (+0x75f), "showMacosMenuBarIcon" (+0x760).
 */
export const BASIC_LOGGING_ENABLED_DEFAULT = true
export const AUTO_CHECK_UPDATES_DEFAULT = true
export const SHOW_MACOS_MENU_BAR_ICON_DEFAULT = true

/** Default at +0x76a is 2 (the trailing byte of `mov word [r12+0x769], 0x201`). */
export const DIAGNOSTIC_LOG_DEFAULTS_VERSION = 2

/**
 * `normalize_ui_preferences` at 0x19e3d90 begins with
 * `cmp byte [rsi+0x76a], 1; ja keep; ... mov byte [rsi+0x76a], 2`, so every
 * stored version 0 or 1 is migrated to 2; newer versions are left alone.
 */
export function normalizeDiagnosticLogDefaultsVersion(value: number): number {
  const version = Math.round(finiteOr(value, DIAGNOSTIC_LOG_DEFAULTS_VERSION))
  return version <= 1 ? DIAGNOSTIC_LOG_DEFAULTS_VERSION : version
}

/* ── Diagnostic log categories (UiPreferences +0x740) ───────────────────── */

/**
 * The original's `LogCategory` enum, read from the byte comparisons in
 * `LogCategory::from_component` (0x2780f80) and the 14-entry name/slice table
 * at 0x35064d8 used by `app_get_ui_preferences` (0x19da6d4–0x19da6ea).
 * `LogCategory::from_name` (0x2781370) trims the input, ASCII-lowercases it,
 * then accepts only these exact ids; anything else becomes `other` (13).
 */
export const LOG_CATEGORIES = [
  'app',
  'workspace',
  'connection',
  'terminal',
  'monitoring',
  'performance',
  'files',
  'transfer',
  'storage',
  'security',
  'updates',
  'integration',
  'logging',
  'other',
] as const

export type LogCategory = (typeof LOG_CATEGORIES)[number]

/** Display names only; the ids above are the native strings. */
export const LOG_CATEGORY_LABELS: Record<LogCategory, string> = {
  app: '应用',
  workspace: '工作区',
  connection: '连接',
  terminal: '终端',
  monitoring: '资源监控',
  performance: '性能',
  files: '文件',
  transfer: '传输',
  storage: '存储',
  security: '安全',
  updates: '更新',
  integration: '集成',
  logging: '日志',
  other: '其他',
}

export type LogCategorySettings = Record<LogCategory, boolean>

/**
 * `default_categories` (inlined at 0x2100bf0) maps all 14 names to `false`;
 * the map itself is materialised at 0x35064d8. So every category starts off.
 */
export function defaultLogCategories(): LogCategorySettings {
  return Object.fromEntries(LOG_CATEGORIES.map((category) => [category, false])) as LogCategorySettings
}

/**
 * `normalize_categories` (0x1fb9ec0) starts from the 14 native defaults and
 * then overlays the stored map. This rebuild keeps only the known ids; the
 * native BTreeMap would also preserve unknown keys, which have no UI.
 */
export function normalizeLogCategories(input: unknown): LogCategorySettings {
  const result = defaultLogCategories()
  if (!input || typeof input !== 'object' || Array.isArray(input)) return result
  for (const category of LOG_CATEGORIES) {
    const value = (input as Record<string, unknown>)[category]
    if (typeof value === 'boolean') result[category] = value
  }
  return result
}

/** `set_preferences` (0x1fb89b0) packs the 14 category bools into bits 0–13. */
export function logCategoryMask(settings: LogCategorySettings): number {
  return LOG_CATEGORIES.reduce((mask, category, index) => {
    return settings[category] ? mask | (1 << index) : mask
  }, 0)
}

/**
 * The pre-version-2 defaults were all `true` except `connection` and
 * `monitoring`, i.e. mask 0x3feb (the 32-bit constant written at 0x1fb96f7).
 * `migrate_categories` (0x1fb96f0) compares a stored 14-key map against that
 * mask; when the map still has the old defaults it is replaced by the new
 * all-false map. `normalize_ui_preferences` (0x19e3d90) gates the migration by
 * bumping any stored `diagnosticLogDefaultsVersion` 0/1 to 2.
 */
export const LEGACY_LOG_CATEGORY_DEFAULTS_MASK = 0x3feb

export function migrateLogCategories(input: unknown, storedVersion = 0): LogCategorySettings {
  const rawVersion = Number.isFinite(storedVersion) ? Math.round(storedVersion) : 0
  if (rawVersion < DIAGNOSTIC_LOG_DEFAULTS_VERSION) {
    const keys = input && typeof input === 'object' && !Array.isArray(input) ? Object.keys(input) : []
    const normalized = normalizeLogCategories(input)
    if (keys.length === LOG_CATEGORIES.length && logCategoryMask(normalized) === LEGACY_LOG_CATEGORY_DEFAULTS_MASK) {
      return defaultLogCategories()
    }
  }
  return normalizeLogCategories(input)
}

export const DEFAULT_THEME_ID = 'fileterm-dark'
export const DEFAULT_THEME_VARIANT = 'classic'
export const DEFAULT_TAB_BAR_LAYOUT = 'single-row'
export const SAVED_THEMES_LIMIT = 63
export const SAVED_THEME_NAME_MAX = 128

/* ── Terminal renderer (UiPreferences +0x30) ──────────────────────────────── */

/**
 * `terminalRenderer` is the third string field of UiPreferences: the serializer
 * at 0x198a390 reads its pointer/length from +0x38/+0x40 and writes the key
 * "terminalRenderer" (0x3f3c20, 16 bytes) at 0x198a4ad. `app_get_ui_preferences`
 * (0x19da500) builds the 5-byte value "webgl" at 0x19da6ce, so a fresh profile
 * starts on WebGL. `normalize_ui_preferences` (0x19e3d90) compares exactly
 * "webgl" (immediate 0x67626577 at 0x19e3ed7, then 'l') and otherwise rewrites
 * the field to the 3-byte "dom" at 0x19e3f15 — the fallback is DOM, not WebGL.
 */
export const TERMINAL_RENDERERS = ['webgl', 'dom'] as const
export type TerminalRenderer = (typeof TERMINAL_RENDERERS)[number]
export const DEFAULT_TERMINAL_RENDERER: TerminalRenderer = 'webgl'
export const TERMINAL_RENDERER_FALLBACK: TerminalRenderer = 'dom'

/** Native behaviour: keep webgl, rewrite every other value (including a
 * missing one) to `dom`. The comparison is exact and case-sensitive. */
export function normalizeTerminalRenderer(value: unknown): TerminalRenderer {
  return value === 'webgl' ? 'webgl' : TERMINAL_RENDERER_FALLBACK
}

/* ── Update channel (UiPreferences +0x5a8) ────────────────────────────────── */

/**
 * The 4-byte default built at 0x19da781 is "beta" (0x61746562), stored in the
 * String field at +0x5a8. `normalize_ui_preferences` (0x19e3d90) reads the
 * field at 0x19e42d8, accepts exactly "beta" or "stable" (the "stab" immediate
 * 0x62617473 is at 0x19e42f2), and rewrites anything else to "beta" at
 * 0x19e4338. So the original's default update channel is Beta.
 */
export const UPDATE_CHANNELS = ['beta', 'stable'] as const
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number]
export const DEFAULT_UPDATE_CHANNEL: UpdateChannel = 'beta'

/** Native behaviour: keep stable, rewrite every other value to beta. */
export function normalizeUpdateChannel(value: unknown): UpdateChannel {
  return value === 'stable' ? 'stable' : DEFAULT_UPDATE_CHANNEL
}

/* ── Overview sections (UiPreferences +0x720 and +0x766..+0x769) ───────────── */

/**
 * The four overview section ids in their native default order, read from
 * `default_overview_section_order` (0x19ed430 → slice at 0x34ed950):
 * lengths 5 / 6 / 14 / 12 and bytes "stats", "recent", "allConnections",
 * "quickActions". The order lives in UiPreferences at +0x720 and the four
 * visibility flags are the booleans at +0x766..+0x769 (serializer 0x198a390,
 * keys "overviewShowStats" … "overviewShowQuickActions").
 */
export const OVERVIEW_SECTIONS = ['stats', 'recent', 'allConnections', 'quickActions'] as const
export type OverviewSection = (typeof OVERVIEW_SECTIONS)[number]

export const DEFAULT_OVERVIEW_SECTION_ORDER: readonly OverviewSection[] = OVERVIEW_SECTIONS

export const OVERVIEW_SECTION_LABELS: Record<OverviewSection, string> = {
  stats: '统计概览',
  recent: '最近连接',
  allConnections: '全部连接',
  quickActions: '快速操作',
}

export const OVERVIEW_SECTION_DESCRIPTIONS: Record<OverviewSection, string> = {
  stats: '连接数量与资源监控摘要',
  recent: '最近使用过的连接卡片',
  allConnections: '全部连接的一行快捷入口',
  quickActions: '本地终端、命令、连接与文档入口',
}

export interface OverviewPreferences {
  order: OverviewSection[]
  visible: Record<OverviewSection, boolean>
}

/**
 * `normalize_ui_preferences` at 0x19e3d90 keeps only these four ids (jump table
 * at 0x3fa8a8 dispatches on length 5 / 6 / 12 / 14, then compares the bytes),
 * drops unknown ids and duplicates, and appends any missing section in the
 * native default order. The result is therefore always four unique entries.
 */
export function normalizeOverviewSectionOrder(order: readonly string[]): OverviewSection[] {
  const out: OverviewSection[] = []
  for (const id of order) {
    const section = OVERVIEW_SECTIONS.find((candidate) => candidate === id)
    if (section && !out.includes(section)) out.push(section)
  }
  for (const section of DEFAULT_OVERVIEW_SECTION_ORDER) {
    if (!out.includes(section)) out.push(section)
  }
  return out
}

/**
 * The native getter at 0x19da500 defaults every section to visible, but issue
 * #20 asks the rebuilt overview to open on the useful part only: the recent
 * connection history. The other three start collapsed (off) and can be turned
 * back on in 设置 → 概览; the stored order is still the native one.
 */
export const OVERVIEW_DEFAULTS_VERSION = 2

export function defaultOverviewPreferences(): OverviewPreferences {
  return {
    order: [...DEFAULT_OVERVIEW_SECTION_ORDER],
    visible: { stats: false, recent: true, allConnections: false, quickActions: false },
  }
}

/**
 * One-time migration from the old all-visible default. A profile the person
 * already customised (any section off) is left exactly as it is; only the old
 * untouched 1.0.x default is moved to the new recent-only view.
 */
export function migrateOverviewPreferences(input: unknown, defaultsVersion: number): OverviewPreferences {
  const prefs = normalizeOverviewPreferences(input)
  if (defaultsVersion >= OVERVIEW_DEFAULTS_VERSION) return prefs
  const oldDefault = OVERVIEW_SECTIONS.every((section) => prefs.visible[section])
  return oldDefault ? defaultOverviewPreferences() : prefs
}

export function normalizeOverviewPreferences(input: unknown): OverviewPreferences {
  const base = defaultOverviewPreferences()
  if (!input || typeof input !== 'object') return base
  const raw = input as { order?: unknown; visible?: unknown }
  const order = Array.isArray(raw.order)
    ? normalizeOverviewSectionOrder(raw.order.filter((id): id is string => typeof id === 'string'))
    : base.order
  const visible = { ...base.visible }
  if (raw.visible && typeof raw.visible === 'object') {
    for (const section of OVERVIEW_SECTIONS) {
      const value = (raw.visible as Record<string, unknown>)[section]
      if (typeof value === 'boolean') visible[section] = value
    }
  }
  return { order, visible }
}

export function moveOverviewSection(
  prefs: OverviewPreferences,
  section: OverviewSection,
  delta: -1 | 1,
): OverviewPreferences {
  const order = [...prefs.order]
  const from = order.indexOf(section)
  const to = from + delta
  if (from < 0 || to < 0 || to >= order.length) return prefs
  order.splice(from, 1)
  order.splice(to, 0, section)
  return { ...prefs, order }
}

export function toggleOverviewSection(
  prefs: OverviewPreferences,
  section: OverviewSection,
): OverviewPreferences {
  return { ...prefs, visible: { ...prefs.visible, [section]: !prefs.visible[section] } }
}

export const LOG_LEVELS = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR'] as const

/**
 * Native command-send scopes, read from the byte comparisons at 0x19edab0:
 *   len 12 -> "selected" + "-ssh"  = "selected-ssh"
 *   len 7  -> "curr" + "ent"       = "current"
 *   len 7  -> "all-" + "-ssh"      = "all-ssh"
 * The getter at 0x19ed670 falls back to "current" when the stored value is
 * neither of these, and its no-file default is also "current".
 */
export const SEND_SCOPES = ['selected-ssh', 'current', 'all-ssh'] as const
export type SendScope = (typeof SEND_SCOPES)[number]
export const SEND_SCOPE_DEFAULT: SendScope = 'current'
export const SEND_SCOPE_LABELS: Record<SendScope, string> = {
  'selected-ssh': '已选 SSH 标签',
  current: '当前标签',
  'all-ssh': '所有 SSH 标签',
}
/** `command-send-preferences.json` (29 bytes, 0x1d) at 0x19ed670 / 0x19edab0. */
export const COMMAND_SEND_PREFERENCES_FILE = 'command-send-preferences.json'
/** selectedTabIds is filtered, then `take(0xc8)` — at most 200 ids. */
export const COMMAND_SEND_SELECTED_LIMIT = 200

/** Any unknown/absent scope reads as the native "current" default. */
export function normalizeSendScope(value: string): SendScope {
  const scope = value.trim()
  return (SEND_SCOPES as readonly string[]).includes(scope)
    ? (scope as SendScope)
    : SEND_SCOPE_DEFAULT
}

/* ── Command history rules ────────────────────────────────────────────────── */

/**
 * Backend rule (0x1e93120): trim the command, drop it when the trimmed text is
 * empty, then keep the first 500 entries. The original terminal UI additionally
 * keeps one entry per exact command (newest wins) before persisting.
 */
export function normalizeCommandHistory<T extends { command: string }>(entries: readonly T[]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const entry of entries) {
    const command = entry.command.trim()
    if (!command || seen.has(command)) continue
    seen.add(command)
    out.push(entry.command === command ? entry : ({ ...entry, command } as T))
    if (out.length >= COMMAND_HISTORY_LIMIT) break
  }
  return out
}

/** Prepend a freshly sent command and re-apply the history rules. */
export function appendCommandHistory<T extends { command: string }>(entries: readonly T[], entry: T): T[] {
  return normalizeCommandHistory([entry, ...entries])
}

/* ── Security: idle auto-lock (0x19ffd30 / 0x19ffa80 / 0x19fe740) ─────────── */

/**
 * The exact `idleLockMinutes` values the original accepts, decoded from the
 * 90-entry relative jump table at 0x3fab7c (values 0–89 → true at 0,1,2,3,5,
 * 10,20,30,60,90) plus the bit mask `0x1000000040000001` tested for 120–180
 * (true at 120,150,180). Everything else is invalid.
 */
export const IDLE_LOCK_MINUTES_ALLOWED = [0, 1, 2, 3, 5, 10, 20, 30, 60, 90, 120, 150, 180] as const
/** An absent security config reads as idleLockMinutes = 0 (lock off) at 0x19fe740. */
export const IDLE_LOCK_DEFAULT_MINUTES = 0

/**
 * Mirrors `normalize_config` at 0x19ffa80: a value outside the supported set is
 * rewritten to 0 rather than clamped to the nearest option.
 */
export function normalizeIdleLockMinutes(value: number): number {
  const minutes = Math.round(finiteOr(value, IDLE_LOCK_DEFAULT_MINUTES))
  return (IDLE_LOCK_MINUTES_ALLOWED as readonly number[]).includes(minutes)
    ? minutes
    : IDLE_LOCK_DEFAULT_MINUTES
}

/* ── Transfer journal rules ───────────────────────────────────────────────── */

/**
 * Mirrors 0x1a04ae0 / 0x1a04e00: unfinished work is never expired, finished
 * tasks fill the remaining slots newest-first, and the whole list is capped at
 * 200. The input array is ordered newest-first in this build.
 */
export function retainTransferHistory<T extends { status: string }>(
  tasks: readonly T[],
  limit = TRANSFER_HISTORY_LIMIT,
): T[] {
  if (tasks.length <= limit) return [...tasks]
  const required = tasks.filter((task) => task.status !== 'done')
  const finished = tasks.filter((task) => task.status === 'done')
  const room = Math.max(0, limit - required.length)
  const keep = new Set(finished.slice(0, room))
  return tasks.filter((task) => task.status !== 'done' || keep.has(task))
}

/* ── Transfer retries (0x1cf10df / 0x1cf17d0) ─────────────────────────────── */

/**
 * `run_directory_transfer` (0x1cef170) retries a file after a transient error:
 *   0x1cf0c32  inc dword [rbx+0x1fc]       ; retryAttempt++
 *   0x1cf10df  cmp dword [rbx+0x1fc], 2
 *   0x1cf10e6  ja 0x1cf1c6c                ; attempt > 2 → give up (2 retries)
 *   0x1cf17d0  eax = retryAttempt; eax -= 1
 *   0x1cf17de  lea ecx, [rax+rax]          ; shift count = 2 × (attempt − 1)
 *   0x1cf17e6  shl edx, cl                ; edx = 1 << (2 × (attempt − 1))
 *   0x1cf1801  mov [rbx+0x208], rdx        ; Duration::from_secs (secs)
 *   0x1cf1808  mov dword [rbx+0x210], 0    ; nanos = 0
 * The first failure waits 1 s, the second 4 s, and the third failure is logged
 * as “file skipped after permanent error” (0x3caa7c) instead of retried.
 */
export const TRANSFER_RETRY_LIMIT = 2
export const TRANSFER_RETRY_BASE_DELAY_MS = 1_000
/** The 32-bit `shl` uses all five bits of CL; ≥ 32 saturates to u64::MAX. */
export const TRANSFER_RETRY_EXPONENT_CAP = 31

/** Native backoff for a 1-based retry attempt: 2^(2 × (attempt − 1)) seconds. */
export function transferRetryDelayMs(retryAttempt: number): number {
  const attempt = Math.max(1, Math.floor(finiteOr(retryAttempt, 1)))
  const exponent = Math.min(TRANSFER_RETRY_EXPONENT_CAP, (attempt - 1) * 2)
  return TRANSFER_RETRY_BASE_DELAY_MS * 2 ** exponent
}

/**
 * The native loop only retries errors it classifies as transient; everything
 * else goes straight to “skipped after permanent error”. That classifier is
 * inlined and has no string table, so the rebuild recognises the transport
 * failures the bridge can report (timeouts, resets, broken pipes, dropped
 * connections) and treats the rest as permanent.
 */
const TRANSIENT_TRANSFER_ERROR =
  /timed? ?out|timeout|reset|broken pipe|econn|epipe|enotconn|network|temporar|unavailable|closed|disconnect|超时|重置|断开|网络|中断/i

export function isTransientTransferError(message: string): boolean {
  return TRANSIENT_TRANSFER_ERROR.test(message)
}

/* ── Keepalive rules ──────────────────────────────────────────────────────── */

export interface KeepalivePolicy {
  enabled: boolean
  /** Seconds; clamped to [5, 3600]. */
  intervalSeconds: number
  /** Missed replies before disconnect; fallback 3, clamped to [1, 32]. */
  maxMisses: number
  /** -1 when disabled, 0 when enabled (the original's sentinel). */
  timeoutSentinel: number
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * Mirrors KeepalivePolicy::from_profile at 0x19cb650.
 *
 * The disassembly gives two independent off-switches:
 *  - `test rcx, rcx; sete al; xor bpl, 1; or bpl, al; jne ...sentinel` at
 *    0x19cb6b2–0x19cb6bf: when the stored interval is 0 (or the enabled flag is
 *    false) the policy is stored with the -1 sentinel, even if
 *    `keepaliveEnabled` says true. A zero interval therefore means "off".
 *  - otherwise the interval is `min(3600, max(5, value))` (`cmp rcx,6;
 *    cmovae rax,rcx`, then `cmp rax,0xe10; cmovb`) and misses is
 *    `min(32, value)` with 0 falling back to 3.
 */
export function resolveKeepalive(
  enabled: boolean,
  intervalSeconds: number,
  maxMisses: number,
): KeepalivePolicy {
  const rawInterval = Math.round(finiteOr(intervalSeconds, KEEPALIVE_INTERVAL_DEFAULT))
  const interval = clamp(rawInterval, KEEPALIVE_INTERVAL_MIN, KEEPALIVE_INTERVAL_MAX)
  const rawMisses = Math.round(finiteOr(maxMisses, KEEPALIVE_MAX_MISSES_DEFAULT))
  const misses = clamp(
    rawMisses || KEEPALIVE_MAX_MISSES_DEFAULT,
    KEEPALIVE_MAX_MISSES_MIN,
    KEEPALIVE_MAX_MISSES_MAX,
  )
  const active = enabled && rawInterval > 0
  return {
    enabled: active,
    intervalSeconds: interval,
    maxMisses: misses,
    timeoutSentinel: active ? 0 : -1,
  }
}

/* ── Reconnect rules ──────────────────────────────────────────────────────── */

export type ReconnectMode = typeof RECONNECT_MODE_DEFAULT | 'auto'

export interface ReconnectPolicy {
  mode: ReconnectMode
  enabled: boolean
  /** 0 disables reconnect; otherwise the value is taken as a u32. */
  maxAttempts: number
  /** Milliseconds, 250..300000. */
  initialDelayMs: number
  /** Milliseconds, never below initialDelayMs and at most 300000. */
  maxDelayMs: number
}

/**
 * Mirrors ReconnectPolicy::from_profile at 0x19c4070:
 * - the attempt field is read as a u64 and accepted only when it fits a u32;
 *   zero attempts means the policy is off;
 * - initialDelayMs = clamp(value, 250, 300000), default 2000;
 * - maxDelayMs = min(value, 300000), raised to at least initialDelayMs, and
 *   when absent the original floors it at 30 s.
 */
export function resolveReconnectPolicy(
  enabled: boolean,
  maxAttempts: number,
  initialDelayMs: number,
  maxDelayMs: number,
): ReconnectPolicy {
  const attempts = clamp(Math.round(finiteOr(maxAttempts, 0)), 0, 0xffffffff)
  const initial = clamp(
    Math.round(finiteOr(initialDelayMs, RECONNECT_INITIAL_DELAY_DEFAULT_MS)),
    RECONNECT_INITIAL_DELAY_MIN_MS,
    RECONNECT_INITIAL_DELAY_MAX_MS,
  )
  const requestedMax = clamp(
    Math.round(finiteOr(maxDelayMs, Math.max(initial, RECONNECT_MAX_DELAY_FLOOR_MS))),
    0,
    RECONNECT_MAX_DELAY_CEILING_MS,
  )
  const effective = Math.max(initial, requestedMax)
  const on = enabled && attempts > 0
  return {
    mode: on ? 'auto' : RECONNECT_MODE_DEFAULT,
    enabled: on,
    maxAttempts: attempts,
    initialDelayMs: initial,
    maxDelayMs: effective,
  }
}

/**
 * Mirrors delay_for_attempt at 0x19c4260: delay = initial × 2^(attempt−1),
 * the exponent is capped at 8, and the result is capped by maxDelayMs.
 */
export function reconnectDelayMs(policy: ReconnectPolicy, attempt: number): number {
  const step = clamp(Math.ceil(finiteOr(attempt, 1)) - 1, 0, RECONNECT_BACKOFF_EXPONENT_CAP)
  return Math.min(policy.maxDelayMs, policy.initialDelayMs * 2 ** step)
}

/** First `count` delays of a policy, for the settings preview. */
export function reconnectBackoff(policy: ReconnectPolicy, count = 4): number[] {
  return Array.from({ length: count }, (_, index) => reconnectDelayMs(policy, index + 1))
}

/** Mirrors port_from_profile at 0x1a0fd30: only 1..=65535 is accepted. */
export function normalizePort(value: number, fallback: number): number {
  const port = Math.round(finiteOr(value, 0))
  return port >= PORT_MIN && port <= PORT_MAX ? port : fallback
}

/* ── Interface clamps ─────────────────────────────────────────────────────── */

/** Mirrors normalize_ui_preferences at 0x19e3d90: 80–200, rounded to 5. */
export function clampUiZoom(value: number): number {
  const rounded = Math.round(finiteOr(value, UI_ZOOM_DEFAULT) / UI_ZOOM_STEP) * UI_ZOOM_STEP
  return clamp(rounded, UI_ZOOM_MIN, UI_ZOOM_MAX)
}

/** Terminal font size clamp from the original renderer (8–28, default 12). */
export function clampTerminalFont(value: number): number {
  return clamp(
    Math.round(finiteOr(value, TERMINAL_FONT_DEFAULT)),
    TERMINAL_FONT_MIN,
    TERMINAL_FONT_MAX,
  )
}

/**
 * Mirrors 0x19e3d90's 0x190 / 0x1f4 / 0x258 test: only 400, 500 and 600 are
 * accepted; every other value is normalised to 400 (never rounded to a
 * neighbour).
 */
export function clampTerminalFontWeight(value: number): number {
  const weight = Math.round(finiteOr(value, TERMINAL_FONT_WEIGHT_DEFAULT))
  return (TERMINAL_FONT_WEIGHTS as readonly number[]).includes(weight)
    ? weight
    : TERMINAL_FONT_WEIGHT_DEFAULT
}

/** LogLevel::parse at 0x20b4320 is case-insensitive over these five names. */
export function normalizeLogLevel(value: string): (typeof LOG_LEVELS)[number] | null {
  const upper = value.trim().toUpperCase()
  return (LOG_LEVELS as readonly string[]).includes(upper) ? (upper as (typeof LOG_LEVELS)[number]) : null
}

/* ── Command templates and folders (0x19e29b0 / 0x2170c20 / 0x216b7c0) ───── */

/** commands.json is the command-template store (0x1423fb4, 13 bytes). */
export const COMMAND_TEMPLATE_FILE = 'commands.json'
/** command-folders.json holds the folder entities (0x1423fa0, 20 bytes). */
export const COMMAND_FOLDER_FILE = 'command-folders.json'
/** `type` written by create_command_template (0x3f2210, 16 bytes). */
export const COMMAND_TEMPLATE_TYPE = 'command-template'
/** `type` written by create_command_folder (0x1423f92, 14 bytes). */
export const COMMAND_FOLDER_TYPE = 'command-folder'
/** id prefixes built by the two creators: "cmd" (0x1423fdf) and "cmd-folder" (0x1423fc1). */
export const COMMAND_TEMPLATE_ID_PREFIX = 'cmd'
export const COMMAND_FOLDER_ID_PREFIX = 'cmd-folder'
/**
 * create_command_template inserts `appendCarriageReturn: true` when the record
 * has no such key: 0x2171ac0 stores the serde Bool tag 1 + value 1 (0x101).
 * app_execute_command_template reads it with Option::or_else, defaulting true.
 */
export const COMMAND_TEMPLATE_APPEND_CR_DEFAULT = true
/** An absent parentId means "root": both creators default it to the empty string. */
export const COMMAND_ROOT_PARENT_ID = ''
/**
 * `order` is a Unix epoch milliseconds number written by create_command_template
 * (0x217132b: SystemTime::now, secs × 1000 + nanos / 1e6) and by
 * create_command_folder (the same conversion at the later `order` insert).
 */
export function commandEntityOrder(now = Date.now()): number {
  return Math.max(0, Math.floor(now))
}

/**
 * The original's placeholder grammar, read from .rodata at 0x13fc176 (11
 * bytes): `\[p#(\d+)\]`. render_command_template (0x19e29b0) builds this regex
 * once (panic text at 0x13fc181, "constant placeholder regex must compile").
 */
export const COMMAND_PLACEHOLDER_REGEX_SOURCE = '\\[p#(\\d+)\\]'
const COMMAND_PLACEHOLDER_REGEX = new RegExp(COMMAND_PLACEHOLDER_REGEX_SOURCE, 'g')

/** Number of positional values a template asks for: the largest `[p#N]`. */
export function commandTemplateParameterCount(command: string): number {
  let count = 0
  for (const match of command.matchAll(COMMAND_PLACEHOLDER_REGEX)) {
    const index = Number(match[1])
    if (Number.isSafeInteger(index) && index > count) count = index
  }
  return count
}

/**
 * Mirrors render_command_template (0x19e29b0):
 *   - each `[p#N]` is 1-based and is replaced by params[N − 1];
 *   - N = 0, a parse failure, or N > params.len() leaves the token unchanged
 *     (the `rax--; cmp rax, len; jae leave` path at 0x19e302e);
 *   - everything between matches is copied through unchanged.
 */
export function renderCommandTemplate(command: string, params: readonly string[]): string {
  return command.replace(COMMAND_PLACEHOLDER_REGEX, (token: string, digits: string) => {
    const index = Number(digits)
    if (!Number.isSafeInteger(index) || index < 1 || index > params.length) return token
    return params[index - 1]
  })
}

/**
 * delete_command_folder (0x216c9f0) removes the folder and rewrites every
 * entity whose parentId equals it to the deleted folder's own parentId, so
 * commands and sub-folders move one level up instead of being orphaned.
 */
export function removeCommandFolder<
  C extends { parentId: string },
  F extends { id: string; parentId: string },
>(commands: readonly C[], folders: readonly F[], id: string): { commands: C[]; folders: F[] } {
  const removed = folders.find((folder) => folder.id === id)
  const parentId = removed?.parentId ?? COMMAND_ROOT_PARENT_ID
  return {
    commands: commands.map((command) =>
      command.parentId === id ? { ...command, parentId } : command,
    ),
    folders: folders
      .filter((folder) => folder.id !== id)
      .map((folder) => (folder.parentId === id ? { ...folder, parentId } : folder)),
  }
}

/* ── Terminal output flow control (0x28374d0 / 0x212fa50 / 0x1a09760) ────── */

/**
 * `OutputQueue::enqueue` at 0x28374d0 grows the batch for a tab while its
 * length stays below 0x4001 bytes, so one batch holds at most 16 KiB:
 *   0x2837732  mov  rsi, [r13+0x28]   ; current batch length
 *   0x2837736  mov  rax, [rsp]        ; incoming length
 *   0x283773a  add  rax, rsi
 *   0x283773d  cmp  rax, 0x4001
 *   0x2837743  jae  saturated         ; 16 KiB + 1 → start another batch
 */
export const TERMINAL_OUTPUT_BATCH_BYTES = 16_384
/**
 * The same function refuses a ninth batch for one tab:
 *   0x2837896  cmp rbx, 7             ; existing batches for this tab
 *   0x283789a  ja  saturated
 * so a tab may hold at most 8 × 16 KiB = 128 KiB of undisplayed output.
 */
export const TERMINAL_OUTPUT_MAX_BATCHES_PER_TAB = 8
export const TERMINAL_OUTPUT_BUDGET_BYTES =
  TERMINAL_OUTPUT_BATCH_BYTES * TERMINAL_OUTPUT_MAX_BATCHES_PER_TAB
/**
 * The whole display queue is capped at 127 batches:
 *   0x283788e  cmp qword [rsp+0x10], 0x7f
 *   0x2837894  ja  saturated
 */
export const TERMINAL_OUTPUT_MAX_BATCHES = 127

/**
 * `TerminalOutputSubscription::should_warn` at 0x212fa50 returns true only
 * when the previous warning is older than 29 s (`cmp rax, 0x1d` at 0x212fb24),
 * i.e. the saturated-queue warning is logged at most once every 30 seconds.
 */
export const TERMINAL_OUTPUT_WARN_INTERVAL_MS = 30_000

/**
 * Exact drop notice built by `append_local_output_chunk` (0x1a09760), whose
 * format string is at 0x3d0de8:
 *   "[FileTerm: local terminal output dropped % bytes while the renderer was busy]"
 * The original wraps it in CRLF.
 */
export const TERMINAL_OUTPUT_DROP_PREFIX = '[FileTerm: local terminal output dropped '

export function terminalOutputDropNotice(droppedBytes: number): string {
  const bytes = Math.max(0, Math.floor(Number.isFinite(droppedBytes) ? droppedBytes : 0))
  return `${TERMINAL_OUTPUT_DROP_PREFIX}${bytes} bytes while the renderer was busy]`
}

/**
 * The 143-byte follow-up at 0x13fcf90, appended when the dropped chunk had the
 * alt-screen flag set (byte +0x20 of LocalOutputChunk):
 *   "[FileTerm: dropped output may include alternate screen transitions;
 *     terminal state may be inconsistent — run `reset` or Ctrl+L to resync]"
 */
export const TERMINAL_OUTPUT_RESYNC_NOTICE =
  '[FileTerm: dropped output may include alternate screen transitions; terminal state may be inconsistent — run `reset` or Ctrl+L to resync]'

/** UTF-8 length, matching the byte counts the native queue uses (`len`). */
export function utf8ByteLength(value: string): number {
  let bytes = 0
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4
      index += 1
    } else bytes += 3
  }
  return bytes
}

/** True when a chunk can switch the alternate screen (ESC [?1049 / ?47 / ?1047). */
export function hasAlternateScreenTransition(value: string | Uint8Array): boolean {
  let text: string
  if (typeof value === 'string') text = value
  else {
    text = ''
    for (const byte of value) text += String.fromCharCode(byte)
  }
  return /\x1b\[\?(?:1049|1047|47)[hl]/.test(text)
}

export interface TerminalOutputCap<T> {
  /** Newest lines that fit in the byte budget. */
  lines: T[]
  droppedLines: number
  droppedBytes: number
  alternateScreen: boolean
}

/**
 * Mirrors the per-tab part of `OutputQueue::enqueue` (0x28374d0): keep at most
 * eight 16 KiB batches by discarding the oldest lines once the text budget is
 * exceeded. The caller decides how to surface `droppedBytes`; the native
 * renderer appends `terminalOutputDropNotice()` and, when the dropped bytes
 * contained an alt-screen switch, `TERMINAL_OUTPUT_RESYNC_NOTICE`.
 */
export function capTerminalOutput<T>(
  lines: readonly T[],
  textOf: (line: T) => string,
  budget = TERMINAL_OUTPUT_BUDGET_BYTES,
  maxLines = 4000,
): TerminalOutputCap<T> {
  let bytes = 0
  let start = lines.length
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const size = utf8ByteLength(textOf(lines[index])) + 1
    if (bytes + size > budget) break
    bytes += size
    start = index
  }
  /* The renderer also keeps at most 4000 rows so a flood of one-byte lines
     cannot turn the log into an unbounded React list; the byte budget remains
     the native limit and normally binds first. */
  start = Math.max(start, lines.length - Math.max(0, Math.floor(maxLines)))
  /* A single line can exceed the budget (a pasted JSON blob, for example);
     keep it instead of returning an empty terminal. */
  if (start >= lines.length && lines.length > 0) start = lines.length - 1
  if (start <= 0) {
    return { lines: [...lines], droppedLines: 0, droppedBytes: 0, alternateScreen: false }
  }
  const dropped = lines.slice(0, start)
  let droppedBytes = 0
  let alternateScreen = false
  for (const line of dropped) {
    const text = textOf(line)
    droppedBytes += utf8ByteLength(text) + 1
    if (!alternateScreen && hasAlternateScreenTransition(text)) alternateScreen = true
  }
  return { lines: lines.slice(start), droppedLines: dropped.length, droppedBytes, alternateScreen }
}
