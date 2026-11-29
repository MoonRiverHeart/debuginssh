import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Plus, RotateCw, Terminal, X } from 'lucide-react'
import type { CommandTemplate, Connection, HistoryEntry, PageId, ProxyRule, Tab } from './types'
import { loadState, saveState } from './storage'
import {
  appendCommandHistory,
  clampTerminalFont,
  clampTerminalFontWeight,
  defaultMonitoringSettings,
  IDLE_LOCK_DEFAULT_MINUTES,
  normalizeCommandHistory,
  normalizeIdleLockMinutes,
  normalizeMonitoringInterval,
  normalizeMonitoringMetrics,
  TERMINAL_FONT_DEFAULT,
  TERMINAL_FONT_WEIGHT_DEFAULT,
  type MonitoringSettings,
} from './mechanics'
import {
  COMMAND_FOLDERS,
  COMMAND_TEMPLATES,
  CONNECTIONS,
  GROUPS,
  HISTORY,
  PROXIES,
  BACKGROUND_SESSIONS,
  SSH_KEYS,
} from './data'
import { TopBar } from './components/TopBar'
import { TabBar } from './components/TabBar'
import { Home } from './components/Home'
import { Connections } from './components/Connections'
import { ConnectionDialog } from './components/ConnectionDialog'
import { TerminalView } from './components/Terminal'
import { TransferView } from './components/Transfer'
import { Commands, CommandDialog } from './components/Commands'
import { Settings } from './components/Settings'
import { Keys, Proxies, Sessions } from './components/Misc'
import { Toast } from './components/ui'

const LOCAL_CONNECTION: Connection = {
  id: 'local-terminal',
  name: '本地终端',
  host: 'localhost',
  port: 22,
  username: 'dev',
  type: 'SSH/SFTP',
  group: '本地',
  note: '本机 Shell（演示）',
  remotePath: '~',
  auth: 'key',
  status: 'online',
  latency: 1,
  lastUsed: '刚刚',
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
  const [tabs, setTabs] = useState<Tab[]>([{ id: 'home-1', kind: 'home', title: '新建标签' }])
  const [activeId, setActiveId] = useState('home-1')
  const [connections, setConnections] = useState<Connection[]>(() => loadState('connections', CONNECTIONS))
  const [history, setHistory] = useState<HistoryEntry[]>(() =>
    normalizeCommandHistory(loadState('history', HISTORY)),
  )
  const [commands, setCommands] = useState<CommandTemplate[]>(() => loadState('commands', COMMAND_TEMPLATES))
  const [proxies, setProxies] = useState<ProxyRule[]>(() => loadState('proxies', PROXIES))
  const [editingConnection, setEditingConnection] = useState<Connection | null | undefined>(undefined)
  const [editingCommand, setEditingCommand] = useState<CommandTemplate | null | undefined>(undefined)
  const [settingsOpen, setSettingsOpen] = useState(false)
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
  const connectingTimers = useRef<Record<string, number>>({})

  const activeTab = tabs.find((t) => t.id === activeId) ?? tabs[0]

  const navActive: PageId | 'transfer' = settingsOpen
    ? 'settings'
    : activeTab?.kind === 'transfer'
      ? 'transfer'
      : activeTab?.kind === 'terminal'
        ? 'connections'
        : page

  const showToast = useCallback((text: string) => {
    setToast({ id: Date.now(), text })
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2800)
  }, [])

  useEffect(() => {
    function onPrompt(event: Event) {
      event.preventDefault()
      setInstallPrompt(event)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  useEffect(() => {
    const url = new URL(window.location.href)
    if (page === 'home') url.searchParams.delete('page')
    else url.searchParams.set('page', page)
    window.history.replaceState(null, '', url)
  }, [page])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    saveState('theme', theme)
  }, [theme])

  useEffect(() => {
    document.documentElement.style.setProperty('--term-font', `${fontSize}px`)
    saveState('fontSize', fontSize)
  }, [fontSize])

  useEffect(() => {
    document.documentElement.style.setProperty('--term-weight', String(fontWeight))
    saveState('termFontWeight', fontWeight)
  }, [fontWeight])

  useEffect(() => {
    saveState('monitoringEnabled', monitoring.enabled)
    saveState('monitoringIntervalSeconds', monitoring.intervalSeconds)
    saveState('monitoringMetrics', monitoring.metrics)
  }, [monitoring])

  useEffect(() => {
    saveState('idleLockMinutes', idleLockMinutes)
  }, [idleLockMinutes])

  // Idle auto-lock: the value is one of the original's supported minute values,
  // 0 means off. Pointer/key/wheel activity resets the countdown.
  useEffect(() => {
    if (!idleLockMinutes || locked) return
    const delay = idleLockMinutes * 60_000
    let timer = window.setTimeout(() => setLocked(true), delay)
    const reset = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setLocked(true), delay)
    }
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'wheel', 'touchstart']
    events.forEach((event) => window.addEventListener(event, reset, { passive: true }))
    return () => {
      window.clearTimeout(timer)
      events.forEach((event) => window.removeEventListener(event, reset))
    }
  }, [idleLockMinutes, locked])

  useEffect(() => {
    return () => {
      Object.values(connectingTimers.current).forEach((t) => window.clearTimeout(t))
      if (toastTimer.current) window.clearTimeout(toastTimer.current)
    }
  }, [])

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
    saveState('proxies', proxies)
  }, [proxies])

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

  const openTerminal = useCallback(
    (conn: Connection) => {
      const existing = tabs.find((t) => t.kind === 'terminal' && t.connectionId === conn.id && t.status !== 'closed')
      if (existing) {
        setActiveId(existing.id)
        return existing.id
      }
      const id = `term-${conn.id}-${Date.now()}`
      const tab: Tab = { id, kind: 'terminal', title: conn.name, connectionId: conn.id, status: 'connecting' }
      setTabs((t) => [...t, tab])
      setActiveId(id)
      const timer = window.setTimeout(() => {
        setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, status: 'online' } : t)))
        delete connectingTimers.current[id]
      }, 850)
      connectingTimers.current[id] = timer
      return id
    },
    [tabs],
  )

  const openLocalTerminal = useCallback(
    (showHistory = false) => {
      const id = openTerminal({ ...LOCAL_CONNECTION, id: `local-${Date.now()}` })
      if (showHistory) setHistorySeed(id)
    },
    [openTerminal],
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
      const timer = connectingTimers.current[id]
      if (timer) window.clearTimeout(timer)
      delete connectingTimers.current[id]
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
    [activeId],
  )

  const saveConnection = useCallback(
    (conn: Connection) => {
      setConnections((prev) => {
        const exists = prev.some((c) => c.id === conn.id)
        return exists ? prev.map((c) => (c.id === conn.id ? conn : c)) : [conn, ...prev]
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

  const saveCommand = useCallback(
    (cmd: CommandTemplate) => {
      setCommands((prev) => {
        const exists = prev.some((c) => c.id === cmd.id)
        return exists ? prev.map((c) => (c.id === cmd.id ? cmd : c)) : [cmd, ...prev]
      })
      setEditingCommand(undefined)
      showToast(editingCommand ? '快捷命令已更新' : '快捷命令已保存')
    },
    [editingCommand, showToast],
  )

  const sendCommand = useCallback(
    (cmd: CommandTemplate) => {
      const target = connections.find((c) => c.status === 'online') ?? connections[0]
      if (!target) {
        showToast('请先创建一个连接')
        return
      }
      const tabId = openTerminal(target)
      setSeed({ tabId, command: cmd.command })
      setHistory((prev) =>
        appendCommandHistory(prev, {
          id: `h-${Date.now()}`,
          command: cmd.command,
          time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
          date: '今天',
          host: `${target.username}@${target.host.split('.')[0]}`,
          exitCode: 0,
          duration: '0.06s',
        }),
      )
      showToast(`已填入 ${target.name} 的终端输入框 · 并记录到命令历史`)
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
        if (settingsOpen) setSettingsOpen(false)
        else if (editingConnection !== undefined) setEditingConnection(undefined)
        else if (editingCommand !== undefined) setEditingCommand(undefined)
      } else if (typing) {
        return
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeId, addTab, closeTab, editingCommand, editingConnection, navigate, settingsOpen])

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
            groups={GROUPS}
            onConnect={openTerminal}
            onEdit={(c) => setEditingConnection(c)}
            onDelete={deleteConnection}
            onNew={() => setEditingConnection(null)}
            onToast={showToast}
          />
        )
      case 'commands':
        return (
          <Commands
            commands={commands}
            onNew={() => setEditingCommand(null)}
            onEdit={(c) => setEditingCommand(c)}
            onDelete={(id) => {
              setCommands((prev) => prev.filter((c) => c.id !== id))
              showToast('快捷命令已删除')
            }}
            onSend={sendCommand}
            onToast={showToast}
          />
        )
      case 'proxies':
        return (
          <Proxies
            proxies={proxies}
            connections={connections}
            onDelete={(id) => setProxies((prev) => prev.filter((proxy) => proxy.id !== id))}
            onToast={showToast}
          />
        )
      case 'keys':
        return <Keys keys={SSH_KEYS} onToast={showToast} />
      case 'sessions':
        return <Sessions sessions={BACKGROUND_SESSIONS} onToast={showToast} />
      default:
        return (
          <Home
            connections={connections}
            historyCount={history.length}
            monitoring={monitoring}
            onNewConnection={() => setEditingConnection(null)}
            onNavigate={(p) => navigate(p)}
            onConnect={openTerminal}
            onOpenTransfer={openTransfer}
            onLocalTerminal={openLocalTerminal}
            onToast={showToast}
          />
        )
    }
  }, [commands, connections, deleteConnection, monitoring, navigate, openLocalTerminal, openTerminal, openTransfer, page, sendCommand, showToast])

  const tabContent = (() => {
    if (!activeTab) return pageContent
    if (activeTab.kind === 'home') return pageContent
    if (activeTab.kind === 'transfer') return <TransferView connections={connections} onToast={showToast} />
    if (activeTab.kind === 'terminal') {
      const conn =
        connections.find((c) => c.id === activeTab.connectionId) ??
        (activeTab.connectionId?.startsWith('local-') ? LOCAL_CONNECTION : null)
      if (!conn) {
        return (
          <div className="terminal-empty" style={{ height: '100%' }}>
            <Terminal size={26} />
            <div>连接已不存在</div>
            <button type="button" className="btn btn-ghost" onClick={() => closeTab(activeTab.id)}>
              关闭标签页
            </button>
          </div>
        )
      }
      return (
        <TerminalView
          connection={conn}
          status={activeTab.status ?? 'online'}
          history={history}
          templates={commands}
          seedCommand={seed?.tabId === activeTab.id ? seed.command : undefined}
          onSeedUsed={() => setSeed(null)}
          historySeed={historySeed === activeTab.id}
          onHistorySeedUsed={() => setHistorySeed(null)}
          onRecord={(entry) => setHistory((prev) => appendCommandHistory(prev, entry))}
          onToast={showToast}
        />
      )
    }
    return pageContent
  })()

  if (closed) {
    return (
      <div className="app">
        <div className="closed-screen">
          <div className="closed-card">
            <div className="brand-logo" style={{ width: 44, height: 44, borderRadius: 12, margin: '0 auto 16px' }}>
              <Terminal size={24} />
            </div>
            <h2>窗口已关闭</h2>
            <p>网页演示版会保留本地状态。重新打开后会回到刚才的工作区。</p>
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
    <div className="app">
      <TopBar
        active={navActive}
        sessionCount={BACKGROUND_SESSIONS.length}
        theme={theme}
        onNavigate={navigate}
        onOpenTransfer={openTransfer}
        onNewConnection={() => setEditingConnection(null)}
        onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        onAddTab={addTab}
        onCloseTab={() => closeTab(activeId)}
        onMinimize={() => showToast('网页版已最小化到后台（演示）')}
        onMaximize={() => {
          if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined)
          else document.documentElement.requestFullscreen().catch(() => showToast('浏览器不允许自动全屏'))
        }}
        onClose={() => setClosed(true)}
        onInstall={installApp}
        onToast={showToast}
      />
      <div className="body">
        <main className="workarea">
          <TabBar
            tabs={tabs}
            activeId={activeId}
            onSelect={setActiveId}
            onClose={closeTab}
            onAdd={addTab}
            onOpenSettings={() => setSettingsOpen(true)}
            onToast={showToast}
          />
          <div className="tab-content">{tabContent}</div>
        </main>
      </div>

      {editingConnection !== undefined ? (
        <ConnectionDialog
          initial={editingConnection}
          groups={[{ id: 'prod', name: '生产环境' }, { id: 'test', name: '测试环境' }, { id: 'net', name: '网络设备' }, { id: 'default', name: '默认分组' }]}
          proxies={proxies}
          onSave={saveConnection}
          onClose={() => setEditingConnection(undefined)}
          onToast={showToast}
        />
      ) : null}

      {editingCommand !== undefined ? (
        <CommandDialog
          initial={editingCommand}
          folders={COMMAND_FOLDERS.filter((f) => f.id !== 'all').map((f) => f.name)}
          onSave={saveCommand}
          onClose={() => setEditingCommand(undefined)}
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
          onLockNow={() => {
            setSettingsOpen(false)
            setLocked(true)
          }}
          onClose={() => setSettingsOpen(false)}
          onClearHistory={() => setHistory([])}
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
              网页演示版不保存系统锁屏密码，点击下方按钮继续。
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

      {toast ? (
        <div className="toast-wrap">
          <Toast key={toast.id} text={toast.text} />
        </div>
      ) : null}
    </div>
  )
}
