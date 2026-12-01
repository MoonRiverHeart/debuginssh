const PREFIX = 'debuginssh.v3.'
const LEGACY_PREFIXES = ['debuginssh.v2.', 'debuginssh.v1.']

/**
 * Issue #43: an installed older build keeps its settings, but a newer build
 * reads the current v3 prefix. Copy every old key forward once, without ever
 * overwriting a value the current build already wrote.
 */
export function migrateLegacyStorage(): void {
  try {
    for (const legacy of LEGACY_PREFIXES) {
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index)
        if (!key || !key.startsWith(legacy)) continue
        const next = `${PREFIX}${key.slice(legacy.length)}`
        if (localStorage.getItem(next) === null) {
          const value = localStorage.getItem(key)
          if (value !== null) localStorage.setItem(next, value)
        }
      }
    }
  } catch {
    /* storage can be unavailable in private windows */
  }
}

export function loadState<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`debuginssh.v3.${key}`)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function saveState<T>(key: string, value: T): void {
  try {
    localStorage.setItem(`debuginssh.v3.${key}`, JSON.stringify(value))
  } catch {
    // Storage can be unavailable in private windows; the demo keeps working in memory.
  }
}
