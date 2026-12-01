import { friendlyServiceError } from './features'

export type AuthInput =
  | { kind: 'password'; password: string }
  | { kind: 'key'; keyPath: string; passphrase?: string }
  | { kind: 'agent' }

export interface ConnectInput {
  id: string
  host: string
  port: number
  username: string
  auth: AuthInput
}

export interface ConnectInfo {
  fingerprint: string
  banner: string
  latency_ms: number
  home: string
}

export interface ExecResult {
  stdout: string
  stderr: string
  exit_code: number
  duration_ms: number
}

export interface FileItem {
  name: string
  path: string
  kind: 'dir' | 'file' | 'link'
  size: number
  modified_ms: number
  permission: string
  owner: string
}

export interface DirListing {
  path: string
  entries: FileItem[]
}

export interface AiAnalyzeResult {
  text: string
  stderr?: string
  exit_code: number
  duration_ms: number
}

export const isDesktop =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

export const GITHUB_URL = 'https://github.com/MoonRiverHeart/debuginssh'

/** Open a link outside the app (#44). Tauri needs the Rust side on Windows. */
export async function openExternal(url: string): Promise<void> {
  if (isDesktop) {
    await invoke('open_external', { url })
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}

/** Native window controls (#42); returns false in a browser tab. */
export async function startWindowDrag(): Promise<boolean> {
  if (!isDesktop) return false
  try {
    await invoke('window_start_drag')
    return true
  } catch {
    return false
  }
}

export async function minimizeWindow(): Promise<boolean> {
  if (!isDesktop) return false
  await invoke('window_minimize')
  return true
}

export async function toggleMaximizeWindow(): Promise<boolean> {
  if (!isDesktop) return false
  await invoke('window_toggle_maximize')
  return true
}

export async function closeWindow(): Promise<boolean> {
  if (!isDesktop) return false
  await invoke('window_close')
  return true
}

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>

/**
 * The web build cannot open a raw SSH socket, so it talks to a tiny local
 * companion (bridge/server.mjs) over loopback HTTP. The desktop build keeps
 * using Tauri's native IPC. This module hides the difference.
 */
type RuntimeMode = 'desktop' | 'bridge' | 'offline'

export interface BridgeInfo {
  app?: string
  version?: string
  native?: boolean
  shell?: boolean
  localShell?: boolean
  telnet?: boolean
  /** Present and true only on companions that expose POST /api/ai/analyze. */
  ai?: boolean
}

export interface ShellRead {
  seq: number
  rev: number
  lines: string[]
  tail: string
  closed: boolean
  reset?: boolean
}
let bridgeMeta: BridgeInfo = {}

const DEFAULT_BRIDGE = 'http://127.0.0.1:17822'
let runtime: RuntimeMode = isDesktop ? 'desktop' : 'offline'
let activeBase = ''
let probing: Promise<boolean> | null = null

export function canConnect(): boolean {
  return runtime === 'desktop' || runtime === 'bridge'
}

export function runtimeMode(): RuntimeMode {
  return runtime
}

/* A live PTY shell is what makes interactive commands (cmd, xmake, y/n
   prompts) work. Older local services and the static page only support
   one-shot exec, so the terminal falls back to that. */
export function shellSupported(): boolean {
  return isDesktop || (runtime === 'bridge' && bridgeMeta.shell === true)
}

/* The local terminal used to be one-shot exec. The native helper and the Node
   companion can both keep a local shell process alive, which is what makes
   PowerShell and interactive programs behave like a terminal. */
export function localShellSupported(): boolean {
  return isDesktop || (runtime === 'bridge' && bridgeMeta.localShell === true)
}

export function telnetSupported(): boolean {
  return isDesktop || (runtime === 'bridge' && bridgeMeta.telnet === true)
}

/* Headless DSH analysis arrived after the first local companions. Older
   helpers still answer /api/health, so the capability flag is the only safe
   way to know whether /api/ai/analyze exists before asking for it. */
export function aiSupported(): boolean {
  return isDesktop || (runtime === 'bridge' && bridgeMeta.ai === true)
}

export function bridgeBase(): string {
  return activeBase
}

export function bridgeInfo(): BridgeInfo {
  return bridgeMeta
}

export function bridgeAddress(): string {
  return (
    activeBase ||
    (typeof localStorage !== 'undefined' ? localStorage.getItem('bridgeEndpoint') : null) ||
    DEFAULT_BRIDGE
  )
}

function rawInvoke(): Invoke {
  const internal = (window as unknown as {
    __TAURI_INTERNALS__?: { invoke?: Invoke }
  }).__TAURI_INTERNALS__
  if (!internal?.invoke) {
    throw new Error('桌面运行环境不可用')
  }
  return internal.invoke.bind(internal)
}

function bridgeCandidates(forceAddress?: string): string[] {
  const values: string[] = []
  if (forceAddress) values.push(forceAddress)
  try {
    const saved = localStorage.getItem('bridgeEndpoint')
    if (saved) values.push(saved)
  } catch {
    /* storage can be unavailable */
  }
  if (typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)) {
    // Only probe the page's own origin when the companion is serving the page
    // (it is a loopback service). On a published site that URL is not an API,
    // and asking for it would leave a 404 in the browser's network log.
    if (/^\[?(127\.0\.0\.1|localhost|::1)\]?$/.test(window.location.hostname)) {
      values.push(window.location.origin)
    }
  }
  values.push(DEFAULT_BRIDGE, 'http://localhost:17822')
  return Array.from(
    new Set(
      values
        .map((value) => value.trim().replace(/\/+$/, ''))
        .filter((value) => /^https?:\/\//.test(value)),
    ),
  )
}

async function checkOne(base: string): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 1800)
  try {
    const response = await fetch(`${base}/api/health`, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!response.ok) return false
    const type = response.headers.get('content-type') || ''
    if (!type.includes('application/json')) return false
    const data = (await response.json()) as {
      ok?: boolean
      ssh?: boolean
      shell?: boolean
      localShell?: boolean
      telnet?: boolean
      ai?: boolean
      app?: string
      version?: string
      native?: boolean
    }
    if (data.ok === true && data.ssh === true) {
      bridgeMeta = {
        app: data.app,
        version: data.version,
        native: data.native === true,
        shell: data.shell === true,
        localShell: data.localShell === true,
        telnet: data.telnet === true,
        ai: data.ai === true,
      }
      return true
    }
    return false
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export async function probeBridge(force = false, address?: string): Promise<boolean> {
  if (isDesktop) {
    runtime = 'desktop'
    return true
  }
  if (runtime === 'bridge' && !force && !address) return true
  if (probing && !address) return probing
  probing = (async () => {
    bridgeMeta = {}
    for (const base of bridgeCandidates(address)) {
      // eslint-disable-next-line no-await-in-loop
      if (await checkOne(base)) {
        activeBase = base
        runtime = 'bridge'
        try {
          localStorage.setItem('bridgeEndpoint', base)
        } catch {
          /* ignore */
        }
        return true
      }
    }
    activeBase = ''
    runtime = 'offline'
    bridgeMeta = {}
    return false
  })()
  try {
    return await probing
  } finally {
    probing = null
  }
}

const ENDPOINTS: Record<string, string> = {
  ssh_connect: '/api/connect',
  ssh_test: '/api/test',
  ssh_exec: '/api/exec',
  ssh_shell_open: '/api/shell/open',
  ssh_shell_read: '/api/shell/read',
  ssh_shell_write: '/api/shell/write',
  ssh_shell_resize: '/api/shell/resize',
  ssh_shell_close: '/api/shell/close',
  ssh_session_state: '/api/session/state',
  local_shell_open: '/api/local/shell/open',
  local_shell_read: '/api/local/shell/read',
  local_shell_write: '/api/local/shell/write',
  local_shell_resize: '/api/local/shell/resize',
  local_shell_close: '/api/local/shell/close',
  telnet_open: '/api/telnet/open',
  telnet_read: '/api/telnet/read',
  telnet_write: '/api/telnet/write',
  telnet_resize: '/api/telnet/resize',
  telnet_close: '/api/telnet/close',
  telnet_state: '/api/telnet/state',
  ssh_disconnect: '/api/disconnect',
  ssh_list: '/api/list',
  local_list: '/api/local/list',
  local_home: '/api/local/home',
  local_exec: '/api/local/exec',
  sftp_upload: '/api/upload',
  sftp_download: '/api/download',
  mkdir_local: '/api/local/mkdir',
  mkdir_remote: '/api/mkdir',
  delete_local: '/api/local/delete',
  delete_remote: '/api/delete',
  ai_analyze: '/api/ai/analyze',
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isDesktop) {
    try {
      return (await rawInvoke()(cmd, args)) as T
    } catch (error) {
      const message =
        typeof error === 'string'
          ? error
          : error instanceof Error
            ? error.message
            : '操作失败'
      throw new Error(message)
    }
  }

  if (runtime !== 'bridge' || !activeBase) {
    throw new Error(
      '网页版需要先启动本地连接服务。点顶部的「一键启动服务」；第一次使用只需下载一次，之后会自动连上。',
    )
  }

  const endpoint = ENDPOINTS[cmd]
  if (!endpoint) throw new Error(`未知操作：${cmd}`)

  let response: Response
  try {
    response = await fetch(`${activeBase}${endpoint}`, {
      method: 'POST',
      mode: 'cors',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(args ?? {}),
    })
  } catch {
    runtime = 'offline'
    throw new Error('和本地连接服务的连接中断了，请确认它仍在运行。')
  }

  const payload = (await response.json().catch(() => null)) as
    | { error?: string }
    | null
  if (!response.ok) {
    throw new Error(
      friendlyServiceError(payload?.error || `本地连接服务返回了错误 (${response.status})`),
    )
  }
  if (payload && typeof payload === 'object' && 'error' in payload && payload.error) {
    throw new Error(friendlyServiceError(payload.error))
  }
  return payload as T
}

export const backend = {
  connect: (input: ConnectInput) => invoke<ConnectInfo>('ssh_connect', { input }),
  test: (input: ConnectInput) => invoke<ConnectInfo>('ssh_test', { input }),
  exec: (id: string, command: string) =>
    invoke<ExecResult>('ssh_exec', { id, command }),
  openShell: (id: string, cols: number, rows: number) =>
    invoke<{ ok: boolean }>('ssh_shell_open', { id, cols, rows }),
  readShell: (id: string, seq: number, rev: number, timeout: number) =>
    invoke<ShellRead>('ssh_shell_read', { id, seq, rev, timeout }),
  writeShell: (id: string, data: string) =>
    invoke<{ ok: boolean }>('ssh_shell_write', { id, data }),
  resizeShell: (id: string, cols: number, rows: number) =>
    invoke<{ ok: boolean }>('ssh_shell_resize', { id, cols, rows }),
  closeShell: (id: string) => invoke<{ ok: boolean }>('ssh_shell_close', { id }),
  sessionState: (id: string) =>
    invoke<{ connected: boolean; shell: boolean }>('ssh_session_state', { id }),
  openLocalShell: (id: string, cols: number, rows: number) =>
    invoke<{ ok: boolean; reused: boolean; shell?: string }>('local_shell_open', {
      id,
      cols,
      rows,
    }),
  readLocalShell: (id: string, seq: number, rev: number, timeout: number) =>
    invoke<ShellRead>('local_shell_read', { id, seq, rev, timeout }),
  writeLocalShell: (id: string, data: string) =>
    invoke<{ ok: boolean }>('local_shell_write', { id, data }),
  resizeLocalShell: (id: string, cols: number, rows: number) =>
    invoke<{ ok: boolean }>('local_shell_resize', { id, cols, rows }),
  closeLocalShell: (id: string) =>
    invoke<{ ok: boolean }>('local_shell_close', { id }),
  telnetOpen: (id: string, host: string, port: number, cols: number, rows: number) =>
    invoke<{ ok: boolean; banner?: string; latency_ms?: number }>('telnet_open', {
      id,
      host,
      port,
      cols,
      rows,
    }),
  readTelnet: (id: string, seq: number, rev: number, timeout: number) =>
    invoke<ShellRead>('telnet_read', { id, seq, rev, timeout }),
  writeTelnet: (id: string, data: string) =>
    invoke<{ ok: boolean }>('telnet_write', { id, data }),
  resizeTelnet: (id: string, cols: number, rows: number) =>
    invoke<{ ok: boolean }>('telnet_resize', { id, cols, rows }),
  closeTelnet: (id: string) => invoke<{ ok: boolean }>('telnet_close', { id }),
  telnetState: (id: string) =>
    invoke<{ connected: boolean; shell: boolean }>('telnet_state', { id }),
  disconnect: (id: string) => invoke<{ ok: boolean }>('ssh_disconnect', { id }),
  listRemote: (id: string, path: string) =>
    invoke<DirListing>('ssh_list', { id, path }),
  listLocal: (path: string) => invoke<DirListing>('local_list', { path }),
  home: () => invoke<string>('local_home'),
  localExec: (command: string) => invoke<ExecResult>('local_exec', { command }),
  upload: (id: string, localPath: string, remotePath: string) =>
    invoke<number>('sftp_upload', { id, localPath, remotePath }),
  download: (id: string, remotePath: string, localPath: string) =>
    invoke<number>('sftp_download', { id, remotePath, localPath }),
  mkdirLocal: (path: string) => invoke<{ ok: boolean }>('mkdir_local', { path }),
  mkdirRemote: (id: string, path: string) =>
    invoke<{ ok: boolean }>('mkdir_remote', { id, path }),
  deleteLocal: (path: string) => invoke<{ ok: boolean }>('delete_local', { path }),
  deleteRemote: (id: string, path: string) =>
    invoke<{ ok: boolean }>('delete_remote', { id, path }),
  aiAnalyze: (text: string, command: string, timeoutSeconds: number) =>
    invoke<AiAnalyzeResult>('ai_analyze', { text, command, timeoutSeconds }),
}

export function errorText(error: unknown): string {
  if (typeof error === 'string') return error
  if (error instanceof Error) return error.message
  return '操作失败'
}
