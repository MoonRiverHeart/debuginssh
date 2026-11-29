export function loadState<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`debuginssh.v2.${key}`)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function saveState<T>(key: string, value: T): void {
  try {
    localStorage.setItem(`debuginssh.v2.${key}`, JSON.stringify(value))
  } catch {
    // Storage can be unavailable in private windows; the demo keeps working in memory.
  }
}
