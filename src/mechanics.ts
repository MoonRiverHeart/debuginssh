/**
 * Real limits and defaults taken from the original FileTerm executable
 * (/bin/fileterm, sha256 d719a114…b32820). Every constant below is traced to a
 * function address in app/MECHANICS.md; this file is the single place the UI
 * reads them from, so the rebuilt screens follow the original's rules instead
 * of invented demo numbers.
 */

/* ── Command history ──────────────────────────────────────────────────────── */

/** command-history.json keeps at most this many entries (0x1f4 at 0x19ede90). */
export const COMMAND_HISTORY_LIMIT = 500
/** The terminal dock only renders the newest 40 (terminal-dock.tsx HISTORY_LIMIT). */
export const COMMAND_HISTORY_UI_LIMIT = 40
export const COMMAND_HISTORY_FILE = 'command-history.json'

/* ── Transfer journal ─────────────────────────────────────────────────────── */

/** transfer-journal.json keeps at most this many tasks (0xc8 at 0x1a04e00). */
export const TRANSFER_HISTORY_LIMIT = 200

/* ── SSH keepalive ────────────────────────────────────────────────────────── */

export const KEEPALIVE_DEFAULT_ENABLED = true
export const KEEPALIVE_INTERVAL_DEFAULT = 30
export const KEEPALIVE_INTERVAL_MIN = 5
export const KEEPALIVE_INTERVAL_MAX = 3600
export const KEEPALIVE_MAX_MISSES_DEFAULT = 3
export const KEEPALIVE_MAX_MISSES_MIN = 1
export const KEEPALIVE_MAX_MISSES_MAX = 32

/* ── Interface preferences ────────────────────────────────────────────────── */

export const UI_ZOOM_DEFAULT = 100
export const UI_ZOOM_MIN = 80
export const UI_ZOOM_MAX = 200
export const UI_ZOOM_STEP = 5

export const TERMINAL_FONT_DEFAULT = 12
export const TERMINAL_FONT_MIN = 8
export const TERMINAL_FONT_MAX = 28

export const DEFAULT_THEME_ID = 'fileterm-dark'
export const DEFAULT_THEME_VARIANT = 'classic'
export const DEFAULT_TAB_BAR_LAYOUT = 'single-row'
export const SAVED_THEMES_LIMIT = 63
export const SAVED_THEME_NAME_MAX = 128

export const LOG_LEVELS = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR'] as const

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

/** Mirrors KeepalivePolicy::from_profile at 0x19cb650. */
export function resolveKeepalive(
  enabled: boolean,
  intervalSeconds: number,
  maxMisses: number,
): KeepalivePolicy {
  const interval = Math.min(
    KEEPALIVE_INTERVAL_MAX,
    Math.max(KEEPALIVE_INTERVAL_MIN, Math.round(finiteOr(intervalSeconds, KEEPALIVE_INTERVAL_DEFAULT))),
  )
  const rawMisses = Math.round(finiteOr(maxMisses, KEEPALIVE_MAX_MISSES_DEFAULT))
  const misses = Math.min(
    KEEPALIVE_MAX_MISSES_MAX,
    Math.max(KEEPALIVE_MAX_MISSES_MIN, rawMisses || KEEPALIVE_MAX_MISSES_DEFAULT),
  )
  return {
    enabled,
    intervalSeconds: interval,
    maxMisses: misses,
    timeoutSentinel: enabled ? 0 : -1,
  }
}

/* ── Interface clamps ─────────────────────────────────────────────────────── */

/** Mirrors normalize_ui_preferences at 0x19e3d90: 80–200, rounded to 5. */
export function clampUiZoom(value: number): number {
  const rounded = Math.round(finiteOr(value, UI_ZOOM_DEFAULT) / UI_ZOOM_STEP) * UI_ZOOM_STEP
  return Math.min(UI_ZOOM_MAX, Math.max(UI_ZOOM_MIN, rounded))
}

/** Terminal font size clamp from the original renderer (8–28, default 12). */
export function clampTerminalFont(value: number): number {
  return Math.min(
    TERMINAL_FONT_MAX,
    Math.max(TERMINAL_FONT_MIN, Math.round(finiteOr(value, TERMINAL_FONT_DEFAULT))),
  )
}

/** LogLevel::parse at 0x20b4320 is case-insensitive over these five names. */
export function normalizeLogLevel(value: string): (typeof LOG_LEVELS)[number] | null {
  const upper = value.trim().toUpperCase()
  return (LOG_LEVELS as readonly string[]).includes(upper) ? (upper as (typeof LOG_LEVELS)[number]) : null
}
