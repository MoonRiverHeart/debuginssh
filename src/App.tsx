import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { RotateCw, Terminal } from 'lucide-react'
import type { AiAnalysisSettings, BackgroundSettings, CommandFolder, CommandTemplate, Connection, HistoryEntry, PageId, ProxyRule, StagedEntry, Tab } from './types'
import { loadState, saveState } from './storage'
import {
  appendCommandHistory,
  clampTerminalFont,
  clampTerminalFontWeight,
  CONNECTION_DEFAULT_GROUP,
  defaultMonitoringSettings,
  defaultOverviewPreferences,
  DEFAULT_TERMINAL_RENDERER,
  DEFAULT_UPDATE_CHANNEL,
  IDLE_LOCK_DEFAULT_MINUTES,
  normalizeCommandHistory,
  normalizeIdleLockMinutes,
  normalizeMonitoringInterval,
  normalizeMonitoringMetrics,
  normalizeOverviewPreferences,
  normalizeTerminalRenderer,
  normalizeUpdateChannel,
  commandTemplateParameterCount,
  hydrateConnectionProfiles,
  hydrateProxyRules,
  migrateOverviewPreferences,
  stampConnectionProfile,
  touchConnectionProfile,
  OVERVIEW_DEFAULTS_VERSION,
  TERMINAL_FONT_DEFAULT,
  TERMINAL_FONT_WEIGHT_DEFAULT,
  type MonitoringSettings,
  type OverviewPreferences,
  type TerminalRenderer,
  type UpdateChannel,
} from './mechanics'
import {
  COMMAND_FOLDER_RECORDS,
  COMMAND_TEMPLATES,
  hydrateCommandFolders,
  hydrateCommandTemplates,
} from './data'
import { backend, canConnect, closeWindow, isDesktop, minimizeWindow, probeBridge, bridgeAddress, bridgeInfo, toggleMaximizeWindow, type AuthInput } from './api'
import {
  clampLineHeight,
  normalizeAiSettings,
  normalizeBackground,
  normalizeStagedEntries,
  TERMINAL_LINE_HEIGHT_DEFAULT,
  AI_BEAUTIFY_TIMEOUT_DEFAULT,
  AI_COMMAND_DEFAULT,
  AI_TIMEOUT_DEFAULT,
} from './features'
import { importPersonalConfig, readPersonalConfig } from './config'
import { TopBar } from './components/TopBar'
import { TabBar } from './components/TabBar'
import { Home } from './components/Home'
import { Connections } from './components/Connections'
import { ConnectionDialog } from './components/ConnectionDialog'
import { CredentialDialog } from './components/CredentialDialog'
import { TerminalView } from './components/Terminal'
import { TransferView } from './components/Transfer'
import { Commands, CommandDialog } from './components/Commands'
import { Settings } from './components/Settings'
import { Keys, Sessions } from './components/Misc'
import { Proxies } from './components/Proxies'
import { Toast } from './components/ui'
import { BridgeDialog, type BridgeState } from './components/BridgeDialog'
import {
  clearSavedPasswords,
  forgetPassword,
  getSavedPassword,
  hasSavedPassword,
  savePassword,
  savedPasswordCount,
} from './secrets'

const LOCAL_CONNECTION: Connection = {
  id: 'local',
  name: '本地终端',
  host: 'localhost',
  port: 0,
  username: 'local',
  type: 'SSH/SFTP',
  group: '本地',
  parentId: '',
  order: 0,
  createdAt: 0,
  updatedAt: 0,
  lastUsedAt: 0,
  note: '本机 Shell',
  remotePath: '.',
  auth: 'key',
  status: 'online',
  latency: 1,
  color: '#34d399',
}

const DEEP_LINK_PAGES: PageId[] = ['home', 'connections', 'commands', 'keys', 'proxies', 'sessions']

function initialPage(): PageId {
  const value = new URLSearchParams(window.location.search).get('page')
  return value && (DEEP_LINK_PAGES as string[]).includes(value) ? (value as PageId) : 'home'
}

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => loadState('theme', 'dark' as const))
  const [page, setPage] = useState<PageId>(initialPage)
  const [closed, setClosed] = useState(false)
  const [closedMode, setClosedMode] = useState<'closed' | 'minimized'>('closed')
  const [closePrompt, setClosePrompt] = useState(false)
  const [tabs, setTabs] = useState<Tab[]>([{ id: 'home-1', kind: 'home', title: '新建标签' }])
  const [activeId, setActiveId] = useState('home-1')
  const [connections, setConnections] = useState<Connection[]>(() =>
    hydrateConnectionProfiles(loadState('connections', [])),
  )
  const [history, setHistory] = useState<HistoryEntry[]>(() =>
    normalizeCommandHistory(loadState('history', [])),
  )
  const [commands, setCommands] = useState<CommandTemplate[]>(() =>
    hydrateCommandTemplates(loadState('commands', COMMAND_TEMPLATES)),
  )
  const [commandFolders, setCommandFolders] = useState<CommandFolder[]>(() =>
    hydrateCommandFolders(loadState('commandFolders', COMMAND_FOLDER_RECORDS)),
  )
  const [proxies, setProxies] = useState<ProxyRule[]>(() =>
    hydrateProxyRules(loadState('proxies', [])),
  )
  const [editingConnection, setEditingConnection] = useState<Connection | null | undefined>(undefined)
  const [editingCommand, setEditingCommand] = useState<CommandTemplate | null | undefined>(undefined)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [bridge, setBridge] = useState<BridgeState>(isDesktop ? 'online' : 'checking')
  const [bridgeOpen, setBridgeOpen] = useState(false)
  const bridgeWasOnline = useRef(false)
  const [idleLockMinutes, setIdleLockMinutes] = useState<number>(() =>
    normalizeIdleLockMinutes(loadState('idleLockMinutes', IDLE_LOCK_DEFAULT_MINUTES)),
  )
  const [locked, setLocked] = useState(false)
  const [fontSize, setFontSize] = useState<number>(() =>
    clampTerminalFont(loadState('fontSize', TERMINAL_FONT_DEFAULT)),
  )
  const [fontWeight, setFontWeight] = useState<number>(() =>
    clampTerminalFontWeight(loadState('termFontWeight', TERMINAL_FONT_WEIGHT_DEFAULT)),
  )
  /* terminalRenderer (+0x30) and updateChannel (+0x5a8) are native
     UiPreferences fields; both are normalised exactly as normalize_ui_preferences
     does (webgl|dom with a dom fallback, beta|stable with a beta fallback). */
  const [terminalRenderer, setTerminalRenderer] = useState<TerminalRenderer>(() =>
    normalizeTerminalRenderer(loadState('terminalRenderer', DEFAULT_TERMINAL_RENDERER)),
  )
  const [updateChannel, setUpdateChannel] = useState<UpdateChannel>(() =>
    normalizeUpdateChannel(loadState('updateChannel', DEFAULT_UPDATE_CHANNEL)),
  )
  const [overview, setOverview] = useState<OverviewPreferences>(() =>
    migrateOverviewPreferences(
      loadState('overviewPreferences', defaultOverviewPreferences()),
      loadState('overviewDefaultsVersion', 0),
    ),
  )
  const [termLineHeight, setTermLineHeight] = useState<number>(() =>
    clampLineHeight(loadState('termLineHeight', TERMINAL_LINE_HEIGHT_DEFAULT)),
  )
  const [background, setBackground] = useState<BackgroundSettings>(() =>
    normalizeBackground(loadState('background', { image: '', opacity: 0.28, blur: 6 })),
  )
  const [errorSound, setErrorSound] = useState<boolean>(() =>
    loadState('errorSoundEnabled', false),
  )
  const [ai, setAi] = useState<AiAnalysisSettings>(() =>
    normalizeAiSettings(
      loadState('aiAnalysis', {
        enabled: false,
        command: AI_COMMAND_DEFAULT,
        analyzeTimeoutSeconds: AI_TIMEOUT_DEFAULT,
        beautifyTimeoutSeconds: AI_BEAUTIFY_TIMEOUT_DEFAULT,
      }),
    ),
  )
  const [staging, setStaging] = useState<StagedEntry[]>(() =>
    normalizeStagedEntries(loadState('staging', [])),
  )
  const [monitoring, setMonitoring] = useState<MonitoringSettings>(() => {
    const base = defaultMonitoringSettings()
    return {
      enabled: loadState('monitoringEnabled', base.enabled),
      intervalSeconds: normalizeMonitoringInterval(
        loadState('monitoringIntervalSeconds', base.intervalSeconds),
      ),
      metrics: normalizeMonitoringMetrics(loadState('monitoringMetrics', base.metrics)),
    }
  })
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null)
  const toastTimer = useRef<number | null>(null)
  const [installPrompt, setInstallPrompt] = useState<Event | null>(null)
  const [seed, setSeed] = useState<{ tabId: string; command: string } | null>(null)
  const [historySeed, setHistorySeed] = useState<string | null>(null)
  const [credential, setCredential] = useState<{
    connection: Connection
    resolve: (auth: AuthInput | null) => void
  } | null>(null)
  const [savedPasswordTotal, setSavedPasswordTotal] = useState(() => savedPasswordCount())
  const authRef = useRef<Record<string, AuthInput>>({})
  const connectionsFileRef = useRef<HTMLInputElement>(null)

  const activeTab = tabs.find((t) => t.id === activeId) ?? tabs[0]

  const navActive: PageId | 'transfer' = settingsOpen
    ? 'settings'
    : activeTab?.kind === 'transfer'
      ? 'transfer'
      : activeTab?.kind === 'terminal'
        ? 'connections'
        : page

  const groups = useMemo(() => {
    const counts = new Map<string, number>()
    for (const connection of connections) {
      const name = connection.group || CONNECTION_DEFAULT_GROUP
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    return Array.from(counts.entries()).map(([name, count]) => ({ id: name, name, count }))
  }, [connections])

  const showToast = useCallback((text: string) => {
    setToast({ id: Date.now(), text })
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2800)
  }, [])

  useEffect(() => {
    if (isDesktop) return
    let alive = true
    async function check(force: boolean) {
      const ok = await probeBridge(force)
      if (!alive) return
      setBridge(ok ? 'online' : 'offline')
      if (ok && bridgeWasOnline.current === false) {
        showToast('本地连接服务已就绪，现在可以真实连接服务器了')
      } else if (!ok && bridgeWasOnline.current) {
        showToast('本地连接服务已断开，网页版暂时无法登录服务器')
      }
      bridgeWasOnline.current = ok
    }
    void check(false)
    const timer = window.setInterval(() => { void check(true) }, 7000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [showToast])

  const retryBridge = useCallback(async (address?: string) => {
    const ok = await probeBridge(true, address)
    setBridge(ok ? 'online' : 'offline')
    bridgeWasOnline.current = ok
    return ok
  }, [])

  useEffect(() => {
    saveState('theme', theme)
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    saveState('connections', connections)
  }, [connections])

  useEffect(() => {
    saveState('history', history)
  }, [history])

  useEffect(() => {
    saveState('commands', commands)
  }, [commands])

  useEffect(() => {
    saveState('commandFolders', commandFolders)
  }, [commandFolders])

  useEffect(() => {
    saveState('proxies', proxies)
  }, [proxies])

  useEffect(() => {
    saveState('idleLockMinutes', idleLockMinutes)
  }, [idleLockMinutes])

  useEffect(() => {
    saveState('fontSize', fontSize)
  }, [fontSize])

  useEffect(() => {
    saveState('termFontWeight', fontWeight)
  }, [fontWeight])

  useEffect(() => {
    saveState('terminalRenderer', terminalRenderer)
    document.documentElement.dataset.renderer = terminalRenderer
  }, [terminalRenderer])

  useEffect(() => {
    saveState('updateChannel', updateChannel)
  }, [updateChannel])

  /* Both values come from the original's UiPreferences: terminalFontSize
     (renderer store, 8–28, default 12) and terminalFontWeight (u16 at +0x75c,
     only 400/500/600). The stylesheet reads them as --term-font/--term-weight. */
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--term-font', `${fontSize}px`)
    root.style.setProperty('--term-weight', String(fontWeight))
  }, [fontSize, fontWeight])

  useEffect(() => {
    saveState('overviewPreferences', overview)
    saveState('overviewDefaultsVersion', OVERVIEW_DEFAULTS_VERSION)
  }, [overview])

  useEffect(() => {
    saveState('termLineHeight', termLineHeight)
    document.documentElement.style.setProperty('--term-line-height', String(termLineHeight))
  }, [termLineHeight])

  useEffect(() => {
    saveState('background', background)
  }, [background])

  useEffect(() => {
    saveState('errorSoundEnabled', errorSound)
  }, [errorSound])

  useEffect(() => {
    saveState('aiAnalysis', ai)
  }, [ai])

  useEffect(() => {
    saveState('staging', staging)
  }, [staging])

  useEffect(() => {
    saveState('monitoringEnabled', monitoring.enabled)
    saveState('monitoringIntervalSeconds', monitoring.intervalSeconds)
    saveState('monitoringMetrics', monitoring.metrics)
  }, [monitoring])

  useEffect(() => {
    function onInstall(event: Event) {
      event.preventDefault()
      setInstallPrompt(event)
    }
    window.addEventListener('beforeinstallprompt', onInstall)
    return () => window.removeEventListener('beforeinstallprompt', onInstall)
  }, [])

  useEffect(() => {
    if (!idleLockMinutes || locked) return
    let timer = window.setTimeout(() => setLocked(true), idleLockMinutes * 60_000)
    function reset() {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setLocked(true), idleLockMinutes * 60_000)
    }
    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'wheel', 'touchstart']
    events.forEach((name) => window.addEventListener(name, reset, { passive: true }))
    return () => {
      window.clearTimeout(timer)
      events.forEach((name) => window.removeEventListener(name, reset))
    }
  }, [idleLockMinutes, locked])

  const ensureHome = useCallback(() => {
    const home = tabs.find((t) => t.kind === 'home')
    if (home) {
      setActiveId(home.id)
      return
    }
    const tab: Tab = { id: `home-${Date.now()}`, kind: 'home', title: '新建标签' }
    setTabs((t) => [...t, tab])
    setActiveId(tab.id)
  }, [tabs])

  const navigate = useCallback(
    (p: PageId) => {
      if (p === 'settings') {
        setSettingsOpen(true)
        return
      }
      setPage(p)
      ensureHome()
    },
    [ensureHome],
  )

  const requestAuth = useCallback(
    async (connection: Connection) => {
      if (!canConnect()) {
        setBridgeOpen(true)
        return null
      }
      /* A password the person chose to save is the quick-connect path: skip
         the dialog and log in with it. If it is rejected, the terminal calls
         onAuthFailed, which forgets it and asks again next time. */
      if (connection.auth === 'password') {
        const saved = await getSavedPassword(connection.id)
        if (saved) return { kind: 'password', password: saved } as AuthInput
      }
      return new Promise<AuthInput | null>((resolve) => {
        setCredential({ connection, resolve })
      })
    },
    [],
  )

  const openTerminal = useCallback(
    async (conn: Connection): Promise<string | undefined> => {
      const existing = tabs.find(
        (t) => t.kind === 'terminal' && t.connectionId === conn.id && t.status !== 'closed',
      )
      if (existing) {
        setActiveId(existing.id)
        return existing.id
      }
      /* Telnet has no pre-shared credential: the server asks for a login at
         the prompt, so the text goes straight into the terminal. */
      const auth = conn.type === 'Telnet' ? undefined : await requestAuth(conn)
      if (conn.type !== 'Telnet' && !auth) return undefined
      const id = `term-${conn.id}-${Date.now()}`
      if (auth) authRef.current[id] = auth
      const tab: Tab = {
        id,
        kind: 'terminal',
        title: conn.name,
        connectionId: conn.id,
        status: 'connecting',
      }
      setTabs((t) => [...t, tab])
      setActiveId(id)
      /* touch_profile (0x215fab0): opening a profile stamps lastUsedAt with the
         current Unix epoch in whole milliseconds. */
      setConnections((prev) =>
        prev.map((item) => (item.id === conn.id ? touchConnectionProfile(item) : item)),
      )
      return id
    },
    [requestAuth, tabs],
  )

  /* Double-clicking a closed tab reconnects it in place. A fresh session id
     makes the old terminal unmount (and release its dead session) before the
     new one connects, so a late disconnect cannot race the new login. */
  const reconnectTab = useCallback(
    async (id: string) => {
      const tab = tabs.find((item) => item.id === id)
      if (!tab || tab.kind !== 'terminal' || tab.status !== 'closed') return
      const local = tab.connectionId === LOCAL_CONNECTION.id
      const conn = local ? LOCAL_CONNECTION : connections.find((c) => c.id === tab.connectionId)
      if (!local && !conn) return
      const target = conn as Connection
      /* The old tab still holds the credentials it connected with; reuse them
         so double-click reconnects without asking again. */
      const auth =
        local || target.type === 'Telnet'
          ? undefined
          : authRef.current[id] ?? (await requestAuth(target))
      if (!local && target.type !== 'Telnet' && !auth) return
      const nextId = local
        ? `term-local-${Date.now()}`
        : `term-${target.id}-${Date.now()}`
      if (auth) authRef.current[nextId] = auth
      setTabs((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, id: nextId, status: 'connecting' } : item,
        ),
      )
      setActiveId((current) => (current === id ? nextId : current))
      showToast(`正在重新连接 ${tab.title}…`)
    },
    [connections, requestAuth, showToast, tabs],
  )

  const handleAuthFailed = useCallback(
    (connectionId: string) => {
      forgetPassword(connectionId)
      setSavedPasswordTotal(savedPasswordCount())
      showToast('保存的密码被服务器拒绝，已清除；请重新连接并输入密码')
    },
    [showToast],
  )

  const openLocalTerminal = useCallback(
    (showHistory = false) => {
      if (!canConnect()) {
        setBridgeOpen(true)
        return
      }
      const id = `term-local-${Date.now()}`
      const tab: Tab = {
        id,
        kind: 'terminal',
        title: '本地终端',
        connectionId: LOCAL_CONNECTION.id,
        status: 'connecting',
      }
      setTabs((t) => [...t, tab])
      setActiveId(id)
      if (showHistory) setHistorySeed(id)
    },
    [showToast],
  )

  const openTransfer = useCallback(() => {
    const existing = tabs.find((t) => t.kind === 'transfer')
    if (existing) {
      setActiveId(existing.id)
      return
    }
    const tab: Tab = { id: `transfer-${Date.now()}`, kind: 'transfer', title: '文件传输' }
    setTabs((t) => [...t, tab])
    setActiveId(tab.id)
  }, [tabs])

  const addTab = useCallback(() => {
    const tab: Tab = { id: `home-${Date.now()}`, kind: 'home', title: '新建标签' }
    setTabs((t) => [...t, tab])
    setActiveId(tab.id)
    setPage('home')
  }, [])

  const closeTab = useCallback(
    (id: string) => {
      const closing = tabs.find((t) => t.id === id)
      if (closing?.kind === 'terminal' && canConnect()) {
        const sessionId = closing.id
        backend.disconnect(sessionId).catch(() => undefined)
      }
      delete authRef.current[id]
      setTabs((prev) => {
        if (prev.length === 1) {
          const fresh: Tab = { id: `home-${Date.now()}`, kind: 'home', title: '新建标签' }
          setActiveId(fresh.id)
          setPage('home')
          return [fresh]
        }
        const index = prev.findIndex((t) => t.id === id)
        const next = prev.filter((t) => t.id !== id)
        if (id === activeId) {
          const neighbour = next[Math.max(0, index - 1)] ?? next[0]
          setActiveId(neighbour.id)
        }
        return next
      })
    },
    [activeId, tabs],
  )

  const mergeImportedConnections = useCallback(
    (imported: Connection[]) => {
      setConnections((prev) => {
        const ids = new Set(prev.map((c) => c.id))
        const added = imported.map((c) =>
          ids.has(c.id) ? { ...c, id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` } : c,
        )
        return [...added, ...prev]
      })
      showToast(`已导入 ${imported.length} 个连接`)
    },
    [showToast],
  )

  const exportConnections = useCallback(() => {
    const blob = new Blob([JSON.stringify(connections, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `debuginssh-connections-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
    showToast(`已导出 ${connections.length} 个连接`)
  }, [connections, showToast])

  const importConnectionsFile = useCallback(
    (file: File) => {
      const reader = new FileReader()
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result))
          if (!Array.isArray(parsed)) throw new Error('文件不是连接列表')
          const valid = parsed.filter(
            (item): item is Connection =>
              item && typeof item.id === 'string' && typeof item.host === 'string' && typeof item.username === 'string',
          )
          if (!valid.length) throw new Error('没有可导入的连接')
          mergeImportedConnections(valid)
        } catch (error) {
          showToast(error instanceof Error ? error.message : '导入失败')
        } finally {
          if (connectionsFileRef.current) connectionsFileRef.current.value = ''
        }
      }
      reader.readAsText(file)
    },
    [mergeImportedConnections, showToast],
  )

  const exportPersonalConfig = useCallback(() => {
    const profile = readPersonalConfig()
    const blob = new Blob([JSON.stringify(profile, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `debuginssh-profile-v${profile.configVersion}-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
    showToast('个人配置已导出（不含密码）')
  }, [showToast])

  const importPersonalConfigFile = useCallback(
    (file: File) => {
      const reader = new FileReader()
      reader.onload = () => {
        try {
          const result = importPersonalConfig(JSON.parse(String(reader.result)))
          showToast(
            `已导入 ${result.imported.length} 项配置` +
              (result.ignored.length ? `，忽略 ${result.ignored.length} 个未知项` : '') +
              '，正在重新载入…',
          )
          window.setTimeout(() => window.location.reload(), 650)
        } catch (error) {
          showToast(error instanceof Error ? error.message : '配置导入失败')
        }
      }
      reader.readAsText(file)
    },
    [showToast],
  )

  const saveConnection = useCallback(
    (conn: Connection) => {
      setConnections((prev) => {
        const existing = prev.find((c) => c.id === conn.id) ?? null
        const next = stampConnectionProfile(conn, existing)
        return existing
          ? prev.map((c) => (c.id === conn.id ? next : c))
          : [next, ...prev]
      })
      setEditingConnection(undefined)
      showToast(editingConnection ? '连接已更新' : '连接已保存')
    },
    [editingConnection, showToast],
  )

  const deleteConnection = useCallback(
    (id: string) => {
      setConnections((prev) => prev.filter((c) => c.id !== id))
      setTabs((prev) => prev.filter((t) => !(t.kind === 'terminal' && t.connectionId === id)))
      showToast('连接已删除')
    },
    [showToast],
  )

  /* services::proxies::save (0x29660e0) keeps the profile in proxies.json and
     the password separately in proxy-secrets.json. The web build seals the
     password with the same local AES-GCM vault as connection passwords; an
     empty password clears the stored secret, as the native save does. */
  const saveProxy = useCallback((rule: ProxyRule, password?: string) => {
    setProxies((prev) => {
      const exists = prev.some((proxy) => proxy.id === rule.id)
      return exists ? prev.map((proxy) => (proxy.id === rule.id ? rule : proxy)) : [...prev, rule]
    })
    if (password) void savePassword(rule.id, password)
    else forgetPassword(rule.id)
  }, [])

  const deleteProxy = useCallback((id: string) => {
    setProxies((prev) => prev.filter((proxy) => proxy.id !== id))
    forgetPassword(id)
  }, [])

  const saveCommand = useCallback(
    (cmd: CommandTemplate) => {
      setCommands((prev) => {
        const exists = prev.some((c) => c.id === cmd.id)
        const next = exists ? prev.map((c) => (c.id === cmd.id ? cmd : c)) : [...prev, cmd]
        /* create_command_template writes order = Unix epoch milliseconds; the
           list keeps that native order. */
        return [...next].sort((a, b) => a.order - b.order)
      })
      setEditingCommand(undefined)
      showToast(editingCommand ? '快捷命令已更新' : '快捷命令已保存')
    },
    [editingCommand, showToast],
  )

  const createCommandFolder = useCallback(
    (folder: CommandFolder) => {
      setCommandFolders((prev) => [...prev, folder])
      showToast(`分类「${folder.name}」已创建`)
    },
    [showToast],
  )

  /* delete_command_folder at 0x216c9f0: every entity whose parentId is the
     deleted folder is rewritten to the folder's own parentId. */
  const deleteCommandFolder = useCallback(
    (id: string) => {
      const target = commandFolders.find((folder) => folder.id === id)
      const parentId = target?.parentId ?? ''
      setCommands((prev) =>
        prev.map((command) => (command.parentId === id ? { ...command, parentId } : command)),
      )
      setCommandFolders((prev) =>
        prev
          .filter((folder) => folder.id !== id)
          .map((folder) => (folder.parentId === id ? { ...folder, parentId } : folder)),
      )
      showToast(
        parentId
          ? `分类「${target?.name ?? id}」已删除，内容移到上一级分类`
          : `分类「${target?.name ?? id}」已删除，内容移到未分类`,
      )
    },
    [commandFolders, showToast],
  )

  const sendCommand = useCallback(
    async (cmd: CommandTemplate, rendered?: string) => {
      const target = connections.find((c) => c.status === 'online') ?? connections[0]
      if (!target) {
        showToast('请先创建一个连接')
        return
      }
      const tabId = await openTerminal(target)
      if (!tabId) return
      const command = rendered ?? cmd.command
      setSeed({ tabId, command })
      setCommands((prev) =>
        prev.map((item) => (item.id === cmd.id ? { ...item, uses: item.uses + 1 } : item)),
      )
      const params = commandTemplateParameterCount(cmd.command)
      showToast(
        params
          ? `已填入参数化命令（${params} 个占位符）到 ${target.name} 的终端输入框`
          : `已填入 ${target.name} 的终端输入框，回车后执行`,
      )
    },
    [connections, openTerminal, showToast],
  )

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const meta = e.ctrlKey || e.metaKey
      const tag = (e.target as HTMLElement)?.tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      if (meta && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        setEditingConnection(null)
      } else if (meta && e.key.toLowerCase() === 't') {
        e.preventDefault()
        addTab()
      } else if (meta && e.key.toLowerCase() === 'w') {
        e.preventDefault()
        closeTab(activeId)
      } else if (meta && e.key === ',') {
        e.preventDefault()
        setSettingsOpen(true)
      } else if (meta && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        navigate('commands')
      } else if (e.key === 'Escape') {
        if (closePrompt) setClosePrompt(false)
        else if (settingsOpen) setSettingsOpen(false)
        else if (editingConnection !== undefined) setEditingConnection(undefined)
        else if (editingCommand !== undefined) setEditingCommand(undefined)
      } else if (typing) {
        return
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeId, addTab, closeTab, closePrompt, editingCommand, editingConnection, navigate, settingsOpen])

  const installApp = useCallback(async () => {
    const prompt = installPrompt as (Event & { prompt?: () => Promise<void>; userChoice?: Promise<unknown> }) | null
    if (prompt?.prompt) {
      await prompt.prompt()
      setInstallPrompt(null)
      showToast('已打开安装窗口')
      return
    }
    showToast('请在浏览器菜单中选择“安装 DebugInSSH / 添加到桌面”')
  }, [installPrompt, showToast])

  const pageContent = useMemo(() => {
    switch (page) {
      case 'connections':
        return (
          <Connections
            connections={connections}
            groups={groups}
            onConnect={openTerminal}
            onEdit={(c) => setEditingConnection(c)}
            onDelete={deleteConnection}
            onNew={() => setEditingConnection(null)}
            onImport={mergeImportedConnections}
            onToast={showToast}
          />
        )
      case 'commands':
        return (
          <Commands
            commands={commands}
            folders={commandFolders}
            onNew={() => setEditingCommand(null)}
            onEdit={(c) => setEditingCommand(c)}
            onDelete={(id) => {
              setCommands((prev) => prev.filter((c) => c.id !== id))
              showToast('快捷命令已删除')
            }}
            onCreateFolder={createCommandFolder}
            onDeleteFolder={deleteCommandFolder}
            onSend={sendCommand}
            onToast={showToast}
          />
        )
      case 'proxies':
        return (
          <Proxies
            proxies={proxies}
            connections={connections}
            onSave={saveProxy}
            onDelete={deleteProxy}
            onToast={showToast}
          />
        )
      case 'keys':
        return <Keys keys={[]} onToast={showToast} />
      case 'sessions':
        return <Sessions sessions={[]} onToast={showToast} />
      default:
        return (
          <Home
            connections={connections}
            historyCount={history.length}
            monitoring={monitoring}
            overview={overview}
            onNewConnection={() => setEditingConnection(null)}
            onNavigate={(p) => navigate(p)}
            onConnect={openTerminal}
            onOpenTransfer={openTransfer}
            onLocalTerminal={openLocalTerminal}
            onOpenBridge={() => setBridgeOpen(true)}
            bridge={isDesktop ? null : bridge}
            onToast={showToast}
          />
        )
    }
  }, [bridge, commandFolders, commands, connections, createCommandFolder, deleteCommandFolder, deleteConnection, groups, history.length, monitoring, navigate, openLocalTerminal, openTerminal, openTransfer, overview, page, proxies, saveProxy, deleteProxy, sendCommand, showToast])

  function renderTerminal(tab: Tab) {
    const local = tab.connectionId === LOCAL_CONNECTION.id
    const conn = local ? LOCAL_CONNECTION : connections.find((c) => c.id === tab.connectionId) ?? null
    if (!conn) {
      return (
        <div className="terminal-empty" style={{ height: '100%' }}>
          <Terminal size={26} />
          <div>连接已不存在</div>
          <button type="button" className="btn btn-ghost" onClick={() => closeTab(tab.id)}>
            关闭标签页
          </button>
        </div>
      )
    }
    return (
      <TerminalView
        key={tab.id}
        sessionId={tab.id}
        connection={conn}
        local={local}
        auth={authRef.current[tab.id]}
        status={tab.status ?? 'online'}
        onStatus={(status) => {
          setTabs((prev) => prev.map((t) => (t.id === tab.id ? { ...t, status } : t)))
          if (!local && conn) {
            setConnections((prev) =>
              prev.map((c) =>
                c.id === conn.id
                  ? {
                      ...c,
                      status: status === 'online' ? 'online' : status === 'closed' ? 'offline' : c.status,
                      lastUsedAt: status === 'online' ? Date.now() : c.lastUsedAt,
                    }
                  : c,
              ),
            )
          }
        }}
        history={history}
        templates={commands}
        seedCommand={seed?.tabId === tab.id ? seed.command : undefined}
        onSeedUsed={() => setSeed(null)}
        historySeed={historySeed === tab.id}
        onHistorySeedUsed={() => setHistorySeed(null)}
        onRecord={(entry) => setHistory((prev) => appendCommandHistory(prev, entry))}
        staging={staging}
        onStagingChange={setStaging}
        errorSound={errorSound}
        ai={ai}
        renderer={terminalRenderer}
        onToast={showToast}
        onReconnect={() => void reconnectTab(tab.id)}
        onAuthFailed={() => {
          if (!local && conn) handleAuthFailed(conn.id)
        }}
      />
    )
  }

  const terminalTabs = tabs.filter((t) => t.kind === 'terminal')
  const hasTransfer = tabs.some((t) => t.kind === 'transfer')
  const showPage = !activeTab || activeTab.kind === 'home'

  if (closed) {
    return (
      <div className="app">
        <div className="closed-screen">
          <div className="closed-card">
            <div className="brand-logo" style={{ width: 44, height: 44, borderRadius: 12, margin: '0 auto 16px' }}>
              <Terminal size={24} />
            </div>
            <h2>{closedMode === 'minimized' ? '窗口已最小化' : '工作区已关闭'}</h2>
            <p>
              {closedMode === 'minimized'
                ? '工作区仍在后台保留。重新打开后会回到刚才的会话。'
                : '工作区内容仍保留在本机。重新打开后会回到刚才的会话。'}
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 22 }}>
              <button type="button" className="btn btn-primary" onClick={() => setClosed(false)}>
                <RotateCw size={15} /> 重新打开
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => window.location.reload()}>
                刷新页面
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={`app ${background.image ? 'has-background' : ''}`}>
      {background.image ? (
        <div
          className="app-background"
          aria-hidden="true"
          style={{
            backgroundImage: `url(${background.image})`,
            opacity: background.opacity,
            filter: `blur(${background.blur}px)`,
          }}
        />
      ) : null}
      <TopBar
        active={navActive}
        sessionCount={tabs.filter((t) => t.kind === 'terminal').length}
        theme={theme}
        onNavigate={navigate}
        onOpenTransfer={openTransfer}
        onNewConnection={() => setEditingConnection(null)}
        onOpenBridge={() => setBridgeOpen(true)}
        bridge={isDesktop ? null : bridge}
        onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        onAddTab={addTab}
        onCloseTab={() => closeTab(activeId)}
        onMinimize={() => {
          void minimizeWindow()
            .then((native) => {
              if (native) return
              setClosedMode('minimized')
              setClosed(true)
            })
            .catch(() => showToast('当前环境无法最小化窗口'))
        }}
        onMaximize={() => {
          void toggleMaximizeWindow()
            .then((native) => {
              if (native) return
              if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined)
              else document.documentElement.requestFullscreen().catch(() => showToast('浏览器不允许自动全屏'))
            })
            .catch(() => showToast('当前环境无法最大化窗口'))
        }}
        onClose={() => setClosePrompt(true)}
        onInstall={installApp}
        onImportConnections={() => connectionsFileRef.current?.click()}
        onExportConnections={exportConnections}
        onToast={showToast}
      />
      <input
        ref={connectionsFileRef}
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) importConnectionsFile(file)
        }}
      />
      <div className="body">
        <main className="workarea">
          <TabBar
            tabs={tabs}
            activeId={activeId}
            onSelect={setActiveId}
            onClose={closeTab}
            onAdd={addTab}
            onReconnect={reconnectTab}
            onOpenSettings={() => setSettingsOpen(true)}
          />
          <div className="tab-content">
            {showPage ? pageContent : null}
            {hasTransfer ? (
              <div
                className="tab-pane"
                style={{ display: activeTab?.kind === 'transfer' ? 'flex' : 'none' }}
              >
                <TransferView connections={connections} onToast={showToast} requestAuth={requestAuth} />
              </div>
            ) : null}
            {terminalTabs.map((tab) => (
              <div
                key={tab.id}
                className="tab-pane"
                style={{ display: tab.id === activeId ? 'flex' : 'none' }}
              >
                {renderTerminal(tab)}
              </div>
            ))}
          </div>
        </main>
      </div>

      {editingConnection !== undefined ? (
        <ConnectionDialog
          initial={editingConnection}
          groups={groups.length ? groups : [{ id: 'default', name: CONNECTION_DEFAULT_GROUP, count: 0 }]}
          proxies={proxies}
          onSave={saveConnection}
          onClose={() => setEditingConnection(undefined)}
          onToast={showToast}
        />
      ) : null}

      {editingCommand !== undefined ? (
        <CommandDialog
          initial={editingCommand}
          folders={commandFolders}
          onSave={saveCommand}
          onClose={() => setEditingCommand(undefined)}
        />
      ) : null}

      {credential ? (
        <CredentialDialog
          connection={credential.connection}
          onCancel={() => {
            credential.resolve(null)
            setCredential(null)
          }}
          onSubmit={(auth, keyPath, remember) => {
            if (keyPath && credential.connection.auth === 'key' && keyPath !== credential.connection.keyPath) {
              const id = credential.connection.id
              setConnections((prev) =>
                prev.map((c) => (c.id === id ? { ...c, keyPath } : c)),
              )
            }
            /* #49: the checkbox was collected by the dialog but never used. */
            if (remember && auth.kind === 'password') {
              void savePassword(credential.connection.id, auth.password).then((ok) => {
                setSavedPasswordTotal(savedPasswordCount())
                showToast(ok ? '密码已加密保存在本机，下次连接自动使用' : '本机存储不可用，密码没有保存')
              })
            }
            credential.resolve(auth)
            setCredential(null)
          }}
        />
      ) : null}

      {bridgeOpen ? (
        <BridgeDialog
          state={bridge}
          address={bridgeAddress()}
          native={bridgeInfo().native === true}
          onClose={() => setBridgeOpen(false)}
          onRetry={retryBridge}
          onToast={showToast}
        />
      ) : null}

      {settingsOpen ? (
        <Settings
          theme={theme}
          onTheme={setTheme}
          fontSize={fontSize}
          onFontSize={(n) => setFontSize(clampTerminalFont(n))}
          fontWeight={fontWeight}
          onFontWeight={(n) => setFontWeight(clampTerminalFontWeight(n))}
          terminalRenderer={terminalRenderer}
          onTerminalRenderer={(value) => setTerminalRenderer(normalizeTerminalRenderer(value))}
          updateChannel={updateChannel}
          onUpdateChannel={(value) => setUpdateChannel(normalizeUpdateChannel(value))}
          overview={overview}
          onOverviewChange={setOverview}
          monitoring={monitoring}
          onMonitoringChange={(next) =>
            setMonitoring({
              enabled: next.enabled,
              intervalSeconds: normalizeMonitoringInterval(next.intervalSeconds),
              metrics: normalizeMonitoringMetrics(next.metrics),
            })
          }
          idleLockMinutes={idleLockMinutes}
          onIdleLockMinutes={(minutes) => setIdleLockMinutes(normalizeIdleLockMinutes(minutes))}
          lineHeight={termLineHeight}
          onLineHeight={(value) => setTermLineHeight(clampLineHeight(value))}
          background={background}
          onBackgroundChange={setBackground}
          errorSound={errorSound}
          onErrorSound={setErrorSound}
          ai={ai}
          onAiChange={setAi}
          onExportConfig={exportPersonalConfig}
          onImportConfig={importPersonalConfigFile}
          onLockNow={() => {
            setSettingsOpen(false)
            setLocked(true)
          }}
          onClose={() => setSettingsOpen(false)}
          onClearHistory={() => setHistory([])}
          savedPasswordCount={savedPasswordTotal}
          onClearSavedPasswords={() => {
            clearSavedPasswords()
            setSavedPasswordTotal(0)
            showToast('已清除全部保存的密码')
          }}
          onToast={showToast}
        />
      ) : null}

      {locked ? (
        <div className="lock-screen" role="dialog" aria-modal="true" aria-label="工作区已锁定">
          <div className="closed-card lock-card">
            <div className="brand-logo" style={{ width: 44, height: 44, borderRadius: 12, margin: '0 auto 16px' }}>
              <Terminal size={24} />
            </div>
            <h2>工作区已锁定</h2>
            <p>
              {idleLockMinutes
                ? `已按「空闲 ${idleLockMinutes} 分钟」设置自动锁定。`
                : '已手动锁定工作区。'}
              <br />
              锁屏只隐藏界面，不会断开正在运行的 SSH 会话。
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 22 }}>
              <button type="button" className="btn btn-primary" onClick={() => setLocked(false)}>
                解锁并继续
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setLocked(false)
                  setSettingsOpen(true)
                }}
              >
                锁定设置
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {closePrompt ? (
        <div
          className="overlay window-prompt-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setClosePrompt(false)
          }}
        >
          <div className="closed-card window-prompt" role="dialog" aria-modal="true" aria-label="关闭窗口">
            <h2>要最小化，还是退出？</h2>
            <p>
              最小化会保留所有 SSH 会话和标签页；退出会结束桌面程序（工作区内容仍保存在本机）。
            </p>
            <div className="window-prompt-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setClosePrompt(false)
                  void minimizeWindow()
                    .then((native) => {
                      if (native) return
                      setClosedMode('minimized')
                      setClosed(true)
                    })
                    .catch(() => showToast('当前环境无法最小化窗口'))
                }}
              >
                最小化到后台
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setClosePrompt(false)
                  void closeWindow()
                    .then((native) => {
                      if (native) return
                      setClosedMode('closed')
                      setClosed(true)
                    })
                    .catch(() => showToast('当前环境无法关闭窗口'))
                }}
              >
                退出程序
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setClosePrompt(false)}>
                取消
              </button>
            </div>
            <small className="window-prompt-note">
              {isDesktop
                ? '桌面版会直接最小化或关闭窗口。'
                : '网页版无法关闭浏览器标签页，退出后会停在工作区关闭页。'}
            </small>
          </div>
        </div>
      ) : null}

      {toast ? (
        <div className="toast-wrap">
          <Toast key={toast.id} text={toast.text} />
        </div>
      ) : null}
    </div>
  )
}
