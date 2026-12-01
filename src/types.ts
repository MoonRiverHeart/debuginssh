export type PageId =
  | 'home'
  | 'connections'
  | 'proxies'
  | 'commands'
  | 'keys'
  | 'sessions'
  | 'settings'

export type TabKind = 'home' | 'terminal' | 'transfer'

export interface Tab {
  id: string
  kind: TabKind
  title: string
  connectionId?: string
  status?: 'connecting' | 'online' | 'closed'
}

export type ConnectionType = 'SSH/SFTP' | 'Telnet' | 'FTP'
export type ConnectionStatus = 'online' | 'idle' | 'offline'

export interface Connection {
  id: string
  name: string
  host: string
  port: number
  username: string
  type: ConnectionType
  group: string
  note: string
  remotePath: string
  auth: 'password' | 'key'
  keyPath?: string
  status: ConnectionStatus
  latency?: number
  lastUsed?: string
  color: string
  favorite?: boolean
  /** ProxyJump hops, at most MAX_JUMP_HOSTS (8). */
  jumpHosts?: string[]
  /** Proxy rule this connection is bound to. */
  proxyId?: string
}

export interface Group {
  id: string
  name: string
  count: number
}

export type LogLevel = 'INFO' | 'WARN' | 'ERROR' | 'DEBUG' | 'TRACE'

export interface LogLine {
  id: string
  time: string
  level: LogLevel
  source: string
  message: string
  detail?: string
  raw: string
  /** The line before escape-sequence cleanup, used to replay full-screen
      programs such as top (issue #36). */
  ansi?: string
  /** Command unit this line belongs to (issue #12). */
  unitId?: string
  /** Set only on the marker line that starts a unit. */
  unitCommand?: string
  /** Carried by the marker so a unit can report its own exit status. */
  unitExit?: number | null
}

/** One saved block in the terminal staging area (issue #12). */
export interface StagedEntry {
  id: string
  title: string
  command: string
  host: string
  time: string
  content: string
  lineCount: number
  level: LogLevel
  createdAt: number
}

/** Page background image settings (issue #16). */
export interface BackgroundSettings {
  image: string
  opacity: number
  blur: number
}

/** Headless DSH analysis configuration (issue #19). */
export interface AiAnalysisSettings {
  enabled: boolean
  command: string
  timeoutSeconds: number
}

export interface CommandFolder {
  /** Native folder id: "cmd-folder" + a counter (0x216b7c0). */
  id: string
  name: string
  /** Parent folder id, "" for a root folder (native default). */
  parentId: string
  /** Unix epoch milliseconds, written by the native creator. */
  order: number
}

export interface CommandTemplate {
  id: string
  name: string
  command: string
  description: string
  /** Parent folder id, "" when the command sits at the root. */
  parentId: string
  /** Unix epoch milliseconds, written by create_command_template. */
  order: number
  /** Native default true; the original sends a carriage return after the command. */
  appendCarriageReturn: boolean
  favorite?: boolean
  uses: number
}

export interface HistoryEntry {
  id: string
  command: string
  time: string
  date: string
  host: string
  exitCode: number | null
  duration: string
  pinned?: boolean
}

export interface FileEntry {
  name: string
  kind: 'dir' | 'file' | 'link'
  size: string
  modified: string
  permission: string
  owner: string
  /** Absolute path reported by the backend. */
  path?: string
}

export interface TransferTask {
  id: string
  name: string
  direction: 'upload' | 'download'
  size: string
  progress: number
  speed: string
  status: 'running' | 'paused' | 'failed' | 'done'
  /** Native `retryAttempt` (TransferTask +0x1fc in 0x1cef170). */
  retryAttempt?: number
  /** Last error text for a failed task. */
  error?: string
}

export interface ProxyRule {
  id: string
  name: string
  host: string
  port: number
  kind: 'SOCKS5' | 'HTTP CONNECT' | 'SSH 隧道'
  auth: string
  connections: number
  status: 'active' | 'idle'
}

export interface SshKey {
  id: string
  name: string
  type: string
  fingerprint: string
  created: string
  usedBy: number
}

export interface BackgroundSession {
  id: string
  name: string
  host: string
  command: string
  started: string
  uptime: string
  status: 'running' | 'idle'
}
