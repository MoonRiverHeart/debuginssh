/**
 * Git repository facts for the file manager (issue #34).
 *
 * The pane runs one shell command through the existing exec endpoint, so the
 * same code works for the local folder and an SSH host, on Windows and Unix.
 * Only read-only git commands are used.
 */

export interface GitCommit {
  hash: string
  author: string
  relative: string
  subject: string
}

export interface GitStatus {
  root: string
  branch: string
  upstream: string
  ahead: number
  behind: number
  staged: number
  modified: number
  untracked: number
  conflicted: number
  clean: boolean
  commit: GitCommit | null
}

const MARK_STATUS = '__DEBUGINSSH_GIT_STATUS__'
const MARK_LOG = '__DEBUGINSSH_GIT_LOG__'

function shellQuote(path: string): string {
  if (/^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\')) {
    return `"${path.replace(/"/g, '""')}"`
  }
  return `'${path.replace(/'/g, `'\\''`)}'`
}

/** One round-trip: repo root, porcelain-v2 status, then the last commit. */
export function gitStatusCommand(path: string): string {
  const target = shellQuote(path)
  return [
    `git -C ${target} rev-parse --show-toplevel 2>&1`,
    `echo ${MARK_STATUS}`,
    `git -C ${target} status --porcelain=v2 --branch 2>&1`,
    `echo ${MARK_LOG}`,
    `git -C ${target} log -1 --format="%h%x1f%an%x1f%ar%x1f%s" 2>&1`,
  ].join('; ')
}

export function parseGitStatus(output: string): GitStatus | null {
  if (!output || !output.includes(MARK_STATUS)) return null
  const statusIndex = output.indexOf(MARK_STATUS)
  const logIndex = output.indexOf(MARK_LOG)
  const rootText = output.slice(0, statusIndex).trim()
  const statusText = output.slice(statusIndex + MARK_STATUS.length, logIndex >= 0 ? logIndex : undefined)
  const logText = logIndex >= 0 ? output.slice(logIndex + MARK_LOG.length) : ''

  const root = rootText.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? ''
  const lines = statusText.split(/\r?\n/)
  let branch = ''
  let upstream = ''
  let ahead = 0
  let behind = 0
  let staged = 0
  let modified = 0
  let untracked = 0
  let conflicted = 0

  for (const line of lines) {
    if (line.startsWith('# branch.head ')) {
      branch = line.slice('# branch.head '.length).trim()
      continue
    }
    if (line.startsWith('# branch.upstream ')) {
      upstream = line.slice('# branch.upstream '.length).trim()
      continue
    }
    if (line.startsWith('# branch.ab ')) {
      const match = line.match(/\+(\d+)\s+-(\d+)/)
      if (match) {
        ahead = Number(match[1])
        behind = Number(match[2])
      }
      continue
    }
    if (line.startsWith('1 ') || line.startsWith('2 ')) {
      const xy = line.slice(2, 4)
      if (xy[0] && xy[0] !== '.') staged += 1
      if (xy[1] && xy[1] !== '.') modified += 1
      continue
    }
    if (line.startsWith('u ')) {
      conflicted += 1
      continue
    }
    if (line.startsWith('? ')) {
      untracked += 1
    }
  }

  if (!branch && !lines.some((line) => line.startsWith('# branch.oid'))) return null

  let commit: GitCommit | null = null
  const logLine = logText.split(/\r?\n/).map((line) => line.trim()).find(Boolean)
  if (logLine && !/^fatal:/i.test(logLine)) {
    const parts = logLine.split('\u001f')
    if (parts.length >= 4) {
      commit = { hash: parts[0], author: parts[1], relative: parts[2], subject: parts.slice(3).join('\u001f') }
    }
  }

  return {
    root,
    branch: branch === '(detached)' ? 'detached' : branch || 'HEAD',
    upstream,
    ahead,
    behind,
    staged,
    modified,
    untracked,
    conflicted,
    clean: staged + modified + untracked + conflicted === 0,
    commit,
  }
}
