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

/** Command send scope: selected | current | all-ssh (0x19edab0). */
export const SEND_SCOPES = ['selected', 'current', 'all-ssh'] as const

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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Mirrors KeepalivePolicy::from_profile at 0x19cb650. */
export function resolveKeepalive(
  enabled: boolean,
  intervalSeconds: number,
  maxMisses: number,
): KeepalivePolicy {
  const interval = clamp(
    Math.round(finiteOr(intervalSeconds, KEEPALIVE_INTERVAL_DEFAULT)),
    KEEPALIVE_INTERVAL_MIN,
    KEEPALIVE_INTERVAL_MAX,
  )
  const rawMisses = Math.round(finiteOr(maxMisses, KEEPALIVE_MAX_MISSES_DEFAULT))
  const misses = clamp(
    rawMisses || KEEPALIVE_MAX_MISSES_DEFAULT,
    KEEPALIVE_MAX_MISSES_MIN,
    KEEPALIVE_MAX_MISSES_MAX,
  )
  return {
    enabled,
    intervalSeconds: interval,
    maxMisses: misses,
    timeoutSentinel: enabled ? 0 : -1,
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

/** LogLevel::parse at 0x20b4320 is case-insensitive over these five names. */
export function normalizeLogLevel(value: string): (typeof LOG_LEVELS)[number] | null {
  const upper = value.trim().toUpperCase()
  return (LOG_LEVELS as readonly string[]).includes(upper) ? (upper as (typeof LOG_LEVELS)[number]) : null
}
