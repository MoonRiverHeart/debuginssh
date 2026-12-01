import { APP_VERSION } from './version'
import {
  defaultLogCategories,
  defaultOverviewPreferences,
  hydrateProxyRules,
  normalizeLogCategories,
  normalizeTerminalRenderer,
  normalizeUpdateChannel,
  type OverviewPreferences,
} from './mechanics'
import {
  AI_BEAUTIFY_TIMEOUT_DEFAULT,
  AI_COMMAND_DEFAULT,
  AI_TIMEOUT_DEFAULT,
  BACKGROUND_BLUR_DEFAULT,
  BACKGROUND_OPACITY_DEFAULT,
  FILTER_HISTORY_LIMIT,
  TERMINAL_LINE_HEIGHT_DEFAULT,
} from './features'
import { loadState, saveState } from './storage'
import type { BackgroundSettings, Connection } from './types'

/**
 * Personal configuration (issue #15).
 *
 * Everything the person can change is stored under `debuginssh.v3.*`. This
 * module exports that set as one versioned JSON file and imports it back. A
 * file written by an older build simply omits the newer keys; those keys are
 * filled with the current defaults, so an upgrade inherits sensible values
 * instead of losing a setting. Passwords are never included (they live under a
 * different prefix and are intentionally not part of the personal profile).
 */
export const CONFIG_VERSION = 2
export const CONFIG_FILE_PREFIX = 'debuginssh.v3.'

export const PERSONAL_CONFIG_KEYS = [
  'theme',
  'terminalRenderer',
  'updateChannel',
  'connections',
  'history',
  'historyPinned',
  'commands',
  'commandFolders',
  'proxies',
  'idleLockMinutes',
  'fontSize',
  'termFontWeight',
  'termLineHeight',
  'overviewPreferences',
  'monitoringEnabled',
  'monitoringIntervalSeconds',
  'monitoringMetrics',
  'keepaliveEnabled',
  'keepaliveInterval',
  'keepaliveMisses',
  'autoCheckUpdates',
  'basicLoggingEnabled',
  'logCategories',
  'diagnosticLogDefaultsVersion',
  'reconnectEnabled',
  'reconnectAttempts',
  'reconnectInitialDelayMs',
  'reconnectMaxDelayMs',
  'defaultPort',
  'defaultRemotePath',
  'background',
  'errorSoundEnabled',
  'aiAnalysis',
  'staging',
  'filterHistory',
  'filterOnlyMatching',
  'overviewDefaultsVersion',
  'configVersion',
] as const

export type PersonalConfigKey = (typeof PERSONAL_CONFIG_KEYS)[number]

export interface PersonalConfigFile {
  app: 'DebugInSSH'
  configVersion: number
  appVersion: string
  exportedAt: string
  data: Record<string, unknown>
}

const DEFAULT_BACKGROUND: BackgroundSettings = {
  image: '',
  opacity: BACKGROUND_OPACITY_DEFAULT,
  blur: BACKGROUND_BLUR_DEFAULT,
}

const DEFAULT_AI = {
  enabled: false,
  command: AI_COMMAND_DEFAULT,
  analyzeTimeoutSeconds: AI_TIMEOUT_DEFAULT,
  beautifyTimeoutSeconds: AI_BEAUTIFY_TIMEOUT_DEFAULT,
}

function overview(): OverviewPreferences {
  return defaultOverviewPreferences()
}

/** Defaults for every key this build understands. */
export function personalConfigDefaults(): Record<PersonalConfigKey, unknown> {
  return {
    theme: 'dark',
    terminalRenderer: 'webgl',
    updateChannel: 'beta',
    connections: [],
    history: [],
    historyPinned: false,
    commands: [],
    commandFolders: [],
    proxies: [],
    idleLockMinutes: 0,
    fontSize: 12,
    termFontWeight: 400,
    termLineHeight: TERMINAL_LINE_HEIGHT_DEFAULT,
    overviewPreferences: overview(),
    monitoringEnabled: true,
    monitoringIntervalSeconds: 1,
    monitoringMetrics: ['load', 'cpu', 'memory', 'swap', 'disk', 'processes', 'network'],
    keepaliveEnabled: true,
    keepaliveInterval: 30,
    keepaliveMisses: 3,
    autoCheckUpdates: true,
    basicLoggingEnabled: true,
    logCategories: defaultLogCategories(),
    diagnosticLogDefaultsVersion: 2,
    reconnectEnabled: false,
    reconnectAttempts: 3,
    reconnectInitialDelayMs: 2000,
    reconnectMaxDelayMs: 30000,
    defaultPort: 22,
    /* "" means the native per-type default (initial_remote_path_for_profile). */
    defaultRemotePath: '',
    background: DEFAULT_BACKGROUND,
    errorSoundEnabled: false,
    aiAnalysis: DEFAULT_AI,
    staging: [],
    filterHistory: [],
    filterOnlyMatching: false,
    /* 0 lets App run the one-time recent-only migration for an old profile. */
    overviewDefaultsVersion: 0,
    configVersion: CONFIG_VERSION,
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function looksLikeConnection(value: unknown): value is Connection {
  return (
    isPlainObject(value) &&
    typeof value.id === 'string' &&
    typeof value.host === 'string' &&
    typeof value.username === 'string'
  )
}

function normalizeValue(key: PersonalConfigKey, value: unknown): unknown | undefined {
  switch (key) {
    case 'connections': {
      if (!Array.isArray(value)) return undefined
      return value.filter(looksLikeConnection)
    }
    case 'proxies':
      /* StoredProxyProfile: keep only native kinds/ports/fields (save's rules). */
      return Array.isArray(value) ? hydrateProxyRules(value) : undefined
    case 'commands':
    case 'commandFolders':
    case 'history':
    case 'staging':
      return Array.isArray(value) ? value : undefined
    case 'filterOnlyMatching':
      return typeof value === 'boolean' ? value : undefined
    case 'filterHistory':
      return Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string').slice(0, FILTER_HISTORY_LIMIT)
        : undefined
    case 'monitoringMetrics':
      return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : undefined
    case 'theme':
      return value === 'light' || value === 'dark' ? value : undefined
    case 'terminalRenderer':
      /* Native normalizer: webgl stays webgl, anything else becomes dom. */
      return typeof value === 'string' ? normalizeTerminalRenderer(value) : undefined
    case 'updateChannel':
      /* Native normalizer: stable stays stable, anything else becomes beta. */
      return typeof value === 'string' ? normalizeUpdateChannel(value) : undefined
    case 'overviewPreferences':
    case 'background':
    case 'aiAnalysis':
      return isPlainObject(value) ? value : undefined
    case 'logCategories':
      return isPlainObject(value) ? normalizeLogCategories(value) : undefined
    case 'historyPinned':
      return typeof value === 'boolean' ? value : undefined
    case 'errorSoundEnabled':
    case 'monitoringEnabled':
    case 'keepaliveEnabled':
    case 'autoCheckUpdates':
    case 'basicLoggingEnabled':
    case 'reconnectEnabled':
      return typeof value === 'boolean' ? value : undefined
    case 'idleLockMinutes':
    case 'fontSize':
    case 'termFontWeight':
    case 'termLineHeight':
    case 'monitoringIntervalSeconds':
    case 'keepaliveInterval':
    case 'keepaliveMisses':
    case 'reconnectAttempts':
    case 'reconnectInitialDelayMs':
    case 'reconnectMaxDelayMs':
    case 'defaultPort':
    case 'overviewDefaultsVersion':
    case 'diagnosticLogDefaultsVersion':
    case 'configVersion':
      return typeof value === 'number' && Number.isFinite(value) ? value : undefined
    case 'defaultRemotePath':
      return typeof value === 'string' ? value : undefined
    default:
      return undefined
  }
}

export interface ImportedPersonalConfig {
  data: Record<string, unknown>
  /** Keys the file provided and this build accepted. */
  imported: PersonalConfigKey[]
  /** Keys present in the file but unknown to this build. */
  ignored: string[]
  sourceVersion: number
}

/**
 * Pure merge used by both the importer and its tests: start from current
 * defaults, overlay every accepted key from the file, and report what was
 * ignored. Unknown/newer keys are not written so they cannot corrupt state.
 */
export function mergePersonalConfig(raw: unknown): ImportedPersonalConfig {
  const defaults = personalConfigDefaults()
  const source = isPlainObject(raw) && isPlainObject(raw.data) ? raw.data : raw
  if (!isPlainObject(source)) throw new Error('这不是 DebugInSSH 的配置文件')
  const imported: PersonalConfigKey[] = []
  const ignored: string[] = []
  const data: Record<string, unknown> = { ...defaults }
  for (const [key, value] of Object.entries(source)) {
    if (key === 'app' || key === 'appVersion' || key === 'exportedAt') continue
    const known = (PERSONAL_CONFIG_KEYS as readonly string[]).includes(key)
    if (!known) {
      ignored.push(key)
      continue
    }
    const configKey = key as PersonalConfigKey
    const normalized = normalizeValue(configKey, value)
    if (normalized === undefined) {
      ignored.push(key)
      continue
    }
    data[configKey] = normalized
    imported.push(configKey)
  }
  const sourceVersion = Number(
    isPlainObject(raw) && Number.isFinite(Number(raw.configVersion))
      ? raw.configVersion
      : data.configVersion,
  )
  data.configVersion = CONFIG_VERSION
  return { data, imported, ignored, sourceVersion }
}

/** Read the live configuration out of local storage. */
export function readPersonalConfig(): PersonalConfigFile {
  const data: Record<string, unknown> = {}
  const defaults = personalConfigDefaults()
  for (const key of PERSONAL_CONFIG_KEYS) {
    data[key] = loadState<unknown>(key, defaults[key])
  }
  data.configVersion = CONFIG_VERSION
  return {
    app: 'DebugInSSH',
    configVersion: CONFIG_VERSION,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    data,
  }
}

/** Write a merged profile and return what changed. */
export function importPersonalConfig(raw: unknown): ImportedPersonalConfig {
  const merged = mergePersonalConfig(raw)
  for (const key of PERSONAL_CONFIG_KEYS) {
    saveState(key, merged.data[key])
  }
  return merged
}

/**
 * Fill settings introduced after the profile was first saved. Called once at
 * start-up. Existing values always win; only absent keys receive defaults, so
 * a future upgrade continues to inherit the person's choices.
 */
export function ensureConfigDefaults(): void {
  const defaults = personalConfigDefaults()
  for (const key of PERSONAL_CONFIG_KEYS) {
    if (key === 'configVersion') continue
    const raw = localStorage.getItem(`${CONFIG_FILE_PREFIX}${key}`)
    if (raw === null) saveState(key, defaults[key])
  }
  if (localStorage.getItem(`${CONFIG_FILE_PREFIX}configVersion`) === null) {
    saveState('configVersion', CONFIG_VERSION)
  }
}
