import { useEffect, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react'
import {
  ArrowRightLeft,
  ChevronDown,
  Download,
  ExternalLink,
  FolderSync,
  Github,
  HelpCircle,
  KeyRound,
  LayoutGrid,
  Maximize2,
  Menu,
  Minus,
  MonitorDown,
  Moon,
  PlugZap,
  Plus,
  RefreshCw,
  RotateCw,
  Server,
  Settings,
  Shield,
  SquareTerminal,
  Sun,
  Terminal,
  Upload,
  Wrench,
  X,
} from 'lucide-react'
import type { PageId } from '../types'
import { APP_VERSION } from '../version'
import { loadState } from '../storage'
import { DEFAULT_UPDATE_CHANNEL, normalizeUpdateChannel } from '../mechanics'
import type { BridgeState } from './BridgeDialog'
import { GITHUB_URL, openExternal, startWindowDrag } from '../api'
import { MenuCheck } from './ui'

type OpenKey = 'file' | 'view' | 'window' | 'help' | 'tools' | 'sheet' | null

const TOOLS: { id: PageId; label: string; desc: string; icon: typeof LayoutGrid }[] = [
  { id: 'commands', label: '快捷命令', desc: '保存常用命令，一键填入终端', icon: SquareTerminal },
  { id: 'keys', label: '密钥管理', desc: '查看本机密钥与指纹', icon: KeyRound },
  { id: 'proxies', label: '代理', desc: 'SOCKS5 与 HTTP CONNECT', icon: Shield },
  { id: 'sessions', label: '后台会话', desc: '查看仍在运行的长任务', icon: RotateCw },
]

export interface TopBarProps {
  active: PageId | 'transfer'
  sessionCount: number
  theme: 'dark' | 'light'
  onNavigate: (p: PageId) => void
  onOpenTransfer: () => void
  onNewConnection: () => void
  onOpenBridge: () => void
  bridge: BridgeState | null
  onToggleTheme: () => void
  onAddTab: () => void
  onCloseTab: () => void
  onMinimize: () => void
  onMaximize: () => void
  onClose: () => void
  onInstall: () => void
  onImportConnections: () => void
  onExportConnections: () => void
  onToast: (text: string) => void
}

export function TopBar(props: TopBarProps) {
  const [open, setOpen] = useState<OpenKey>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const toolsRef = useRef<HTMLDivElement>(null)
  const dragCleanup = useRef<(() => void) | null>(null)

  useEffect(() => () => dragCleanup.current?.(), [])

  /* The title bar drags only after the pointer really moves; a plain click
     stays free for the double-click to maximize/restore (#52). Tauri's
     only maximizes on double-click and cannot restore,
     so the attribute is gone and this handler owns both gestures. */
  function beginTitlebarDrag(event: ReactMouseEvent<HTMLElement>) {
    if (event.button !== 0) return
    const target = event.target as HTMLElement
    if (target.closest('button, a, input, select, textarea, .menu-root')) return
    const startX = event.clientX
    const startY = event.clientY
    let started = false
    const cleanup = () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', cleanup)
      if (dragCleanup.current === cleanup) dragCleanup.current = null
    }
    const onMove = (move: MouseEvent) => {
      if (started) return
      if (Math.abs(move.clientX - startX) + Math.abs(move.clientY - startY) <= 4) return
      started = true
      cleanup()
      void startWindowDrag()
    }
    dragCleanup.current?.()
    dragCleanup.current = cleanup
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', cleanup)
  }

  useEffect(() => {
    function onDown(e: MouseEvent) {
      const target = e.target as Node
      const el = e.target as HTMLElement
      if (rootRef.current && !rootRef.current.contains(target)) setOpen(null)
      else if (open === 'tools' && toolsRef.current && !toolsRef.current.contains(target)) setOpen(null)
      else if (!el.closest('.menu-root') && !el.closest('.topnav') && !el.closest('.topnav-sheet') && !el.closest('.mobile-menu-btn')) {
        setOpen(null)
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(null)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const close = () => setOpen(null)
  const go = (p: PageId) => {
    close()
    props.onNavigate(p)
  }

  const item = (label: string, icon: ReactNode, action: () => void, shortcut?: string) => (
    <button
      type="button"
      className="menu-item"
      onClick={() => {
        close()
        action()
      }}
    >
      <span style={{ width: 16, color: 'var(--text-3)', display: 'grid', placeItems: 'center' }}>{icon}</span>
      <span>{label}</span>
      {shortcut ? <span className="shortcut">{shortcut}</span> : null}
    </button>
  )

  const toolsActive = (['commands', 'keys', 'proxies', 'sessions'] as string[]).includes(props.active)

  const navButton = (id: PageId | 'transfer', label: string, Icon: typeof LayoutGrid, onClick?: () => void) => (
    <button
      type="button"
      className={`topnav-item ${props.active === id ? 'active' : ''}`}
      aria-current={props.active === id ? 'page' : undefined}
      onClick={() => (onClick ? (close(), onClick()) : go(id as PageId))}
      title={label}
    >
      <Icon size={15} strokeWidth={1.8} />
      <span className="topnav-label">{label}</span>
    </button>
  )

  return (
    <div className="titlebar" ref={rootRef}>
      <button
        type="button"
        className="win-btn mobile-menu-btn"
        aria-label="打开导航"
        aria-expanded={open === 'sheet'}
        onClick={() => setOpen(open === 'sheet' ? null : 'sheet')}
      >
        <Menu size={17} />
      </button>

      <div
        className="top-brand"
        onMouseDown={beginTitlebarDrag}
        onDoubleClick={(event) => {
          if ((event.target as HTMLElement).closest('button, a')) return
          event.preventDefault()
          props.onMaximize()
        }}
      >
        <span className="brand-logo" aria-hidden>
          <Terminal size={15} strokeWidth={2.2} />
        </span>
        <span className="brand-name">DebugInSSH</span>
        <span className="brand-version">v{APP_VERSION}</span>
      </div>

      <span className="titlebar-sep nav-sep" aria-hidden />

      <nav className="topnav" aria-label="主导航">
        {navButton('home', '概览', LayoutGrid)}
        {navButton('connections', '连接管理', Server)}
        {navButton('transfer', '文件传输', ArrowRightLeft, props.onOpenTransfer)}
        <div className="menu-root" ref={toolsRef}>
          <button
            type="button"
            className={`topnav-item ${toolsActive ? 'active' : ''}`}
            aria-expanded={open === 'tools'}
            aria-haspopup="menu"
            title="工具"
            onClick={() => setOpen(open === 'tools' ? null : 'tools')}
          >
            <Wrench size={15} strokeWidth={1.8} />
            <span className="topnav-label">工具</span>
            <ChevronDown size={12} className="topnav-chevron" />
            {props.sessionCount > 0 ? <span className="topnav-count">{props.sessionCount}</span> : null}
          </button>
          {open === 'tools' ? (
            <div className="menu-dropdown tools-drop" role="menu" aria-label="工具">
              <div className="tools-pop-head">
                <span>工具</span>
                <small>非核心功能收在这里</small>
              </div>
              {TOOLS.map(({ id, label, desc, icon: ToolIcon }) => (
                <button
                  type="button"
                  key={id}
                  className={`tools-item ${props.active === id ? 'active' : ''}`}
                  onClick={() => go(id)}
                >
                  <span className="tools-item-icon">
                    <ToolIcon size={16} />
                  </span>
                  <span className="tools-item-copy">
                    <b>{label}</b>
                    <small>{desc}</small>
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        {navButton('settings', '设置', Settings)}
      </nav>

      <span className="titlebar-sep nav-sep" aria-hidden />

      <div className="menu-root">
        <button
          type="button"
          className={`menu-trigger ${open === 'file' ? 'open' : ''}`}
          onClick={() => setOpen(open === 'file' ? null : 'file')}
        >
          文件
        </button>
        {open === 'file' ? (
          <div className="menu-dropdown">
            {item('新建连接', <Plus size={14} />, props.onNewConnection, 'Ctrl N')}
            {item('打开文件传输', <FolderSync size={14} />, props.onOpenTransfer, 'Ctrl ⇧ F')}
            {item('新建快捷命令', <Terminal size={14} />, () => props.onNavigate('commands'), 'Ctrl K')}
            <div className="menu-sep" />
            {item('导入连接…', <Download size={14} />, props.onImportConnections)}
            {item('导出连接…', <Upload size={14} />, props.onExportConnections)}
            <div className="menu-sep" />
            {item('安装到桌面', <MonitorDown size={14} />, props.onInstall)}
            {item('设置', <Settings size={14} />, () => props.onNavigate('settings'), 'Ctrl ,')}
            {item('关闭窗口', <X size={14} />, props.onClose, 'Alt F4')}
          </div>
        ) : null}
      </div>

      <div className="menu-root">
        <button
          type="button"
          className={`menu-trigger ${open === 'view' ? 'open' : ''}`}
          onClick={() => setOpen(open === 'view' ? null : 'view')}
        >
          视图
        </button>
        {open === 'view' ? (
          <div className="menu-dropdown">
            <button type="button" className="menu-item" onClick={() => { close(); props.onToggleTheme() }}>
              <span style={{ width: 16 }}>{props.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}</span>
              <span>{props.theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}</span>
            </button>
            <button type="button" className="menu-item" onClick={() => { close(); props.onNavigate('settings') }}>
              <span style={{ width: 16 }}><Settings size={14} /></span>
              <span>外观与主题</span>
            </button>
            <div className="menu-sep" />
            <div className="menu-item" style={{ cursor: 'default', color: 'var(--text-3)' }}>
              <span style={{ width: 16 }}><MenuCheck on /></span>
              <span>格式化日志输出</span>
            </div>
          </div>
        ) : null}
      </div>

      <div className="menu-root">
        <button
          type="button"
          className={`menu-trigger ${open === 'window' ? 'open' : ''}`}
          onClick={() => setOpen(open === 'window' ? null : 'window')}
        >
          窗口
        </button>
        {open === 'window' ? (
          <div className="menu-dropdown">
            {item('新建标签页', <Plus size={14} />, props.onAddTab, 'Ctrl T')}
            {item('关闭当前标签页', <X size={14} />, props.onCloseTab, 'Ctrl W')}
            <div className="menu-sep" />
            {item('重新加载', <RotateCw size={14} />, () => window.location.reload(), 'Ctrl R')}
            {item('最大化 / 还原', <Maximize2 size={14} />, props.onMaximize, 'F11')}
            {item('最小化', <Minus size={14} />, props.onMinimize)}
          </div>
        ) : null}
      </div>

      <div className="menu-root">
        <button
          type="button"
          className={`menu-trigger ${open === 'help' ? 'open' : ''}`}
          onClick={() => setOpen(open === 'help' ? null : 'help')}
        >
          帮助
        </button>
        {open === 'help' ? (
          <div className="menu-dropdown">
            {item('使用说明', <HelpCircle size={14} />, () => props.onToast('用顶部导航切换页面，标签页里打开终端和文件传输'))}
            {item('检查更新', <RefreshCw size={14} />, () => {
              /* The original's updateChannel (+0x5a8) defaults to beta; the
                 channel is part of the update check answer. */
              const channel = normalizeUpdateChannel(loadState('updateChannel', DEFAULT_UPDATE_CHANNEL))
              props.onToast(`已是最新版本 · v${APP_VERSION}（${channel === 'beta' ? 'Beta' : 'Stable'} 通道）`)
            })}
            <a
              className="menu-item"
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => {
                event.preventDefault()
                close()
                void openExternal(GITHUB_URL)
              }}
            >
              <span style={{ width: 16, color: 'var(--text-3)', display: 'grid', placeItems: 'center' }}>
                <Github size={14} />
              </span>
              <span>GitHub 仓库</span>
              <ExternalLink size={12} className="shortcut" />
            </a>
          </div>
        ) : null}
      </div>

      <div
        className="titlebar-drag"
        onMouseDown={beginTitlebarDrag}
        onDoubleClick={(event) => {
          event.preventDefault()
          props.onMaximize()
        }}
      />

      {props.bridge ? (
        <button
          type="button"
          className={`bridge-pill ${props.bridge}`}
          onClick={props.onOpenBridge}
          title="网页版通过本机的一键启动小程序连接真实服务器"
        >
          <span className="bridge-pill-dot" />
          <PlugZap size={13} />
          <span className="bridge-pill-label">
            {props.bridge === 'online'
              ? '本地服务已连接'
              : props.bridge === 'checking'
                ? '检测本地服务'
                : '一键启动服务'}
          </span>
        </button>
      ) : null}

      <div className="window-controls">
        <button type="button" className="win-btn" aria-label="最小化" title="最小化" onClick={props.onMinimize}>
          <Minus size={15} strokeWidth={1.7} />
        </button>
        <button type="button" className="win-btn" aria-label="最大化" title="最大化" onClick={props.onMaximize}>
          <Maximize2 size={13} strokeWidth={1.7} />
        </button>
        <button type="button" className="win-btn close" aria-label="关闭" title="关闭" onClick={props.onClose}>
          <X size={16} strokeWidth={1.7} />
        </button>
      </div>

      {open === 'sheet' ? (
        <>
          <button type="button" className="nav-backdrop" aria-label="关闭导航" onClick={close} />
          <div className="topnav-sheet" role="dialog" aria-label="导航">
            <div className="sheet-brand">
              <span className="brand-logo" aria-hidden>
                <Terminal size={16} strokeWidth={2.2} />
              </span>
              <span className="brand-name">DebugInSSH</span>
              <span className="brand-version">v{APP_VERSION}</span>
            </div>
            <nav className="sheet-nav" aria-label="主导航">
              <button
                type="button"
                className={`sheet-nav-item ${props.active === 'home' ? 'active' : ''}`}
                onClick={() => go('home')}
              >
                <LayoutGrid size={17} /> 概览
              </button>
              <button
                type="button"
                className={`sheet-nav-item ${props.active === 'connections' ? 'active' : ''}`}
                onClick={() => go('connections')}
              >
                <Server size={17} /> 连接管理
              </button>
              <button
                type="button"
                className={`sheet-nav-item ${props.active === 'transfer' ? 'active' : ''}`}
                onClick={() => { close(); props.onOpenTransfer() }}
              >
                <ArrowRightLeft size={17} /> 文件传输
              </button>
              <button
                type="button"
                className={`sheet-nav-item ${props.active === 'settings' ? 'active' : ''}`}
                onClick={() => go('settings')}
              >
                <Settings size={17} /> 设置
              </button>
            </nav>
            <div className="sheet-tools">
              <span className="sheet-label">工具</span>
              {TOOLS.map(({ id, label, icon: ToolIcon }) => (
                <button
                  type="button"
                  key={id}
                  className={`sheet-nav-item ${props.active === id ? 'active' : ''}`}
                  onClick={() => go(id)}
                >
                  <ToolIcon size={17} /> {label}
                  {id === 'sessions' && props.sessionCount > 0 ? <span className="topnav-count">{props.sessionCount}</span> : null}
                </button>
              ))}
            </div>
            <div className="sheet-foot">
              {props.bridge ? (
                <button type="button" className="side-link" onClick={() => { close(); props.onOpenBridge() }}>
                  <PlugZap size={16} /> <span>{props.bridge === 'online' ? '本地服务已连接' : '启动本地服务'}</span>
                </button>
              ) : null}
              <a
                className="side-link"
                href={GITHUB_URL}
                target="_blank"
                rel="noreferrer"
                onClick={(event) => {
                  event.preventDefault()
                  close()
                  void openExternal(GITHUB_URL)
                }}
              >
                <Github size={16} /> <span>GitHub</span>
              </a>
              <button type="button" className="side-version" onClick={() => props.onToast(`已是最新版本 · v${APP_VERSION}`)}>
                <span className="dot" /> v{APP_VERSION} · 已是最新
              </button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}
