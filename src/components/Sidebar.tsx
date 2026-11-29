import { useEffect, useRef, useState } from 'react'
import {
  ArrowRightLeft,
  ChevronRight,
  Code2,
  Github,
  KeyRound,
  LayoutGrid,
  RotateCw,
  Settings,
  Shield,
  SquareTerminal,
  Wrench,
} from 'lucide-react'
import type { PageId } from '../types'

type NavEntry = { id: PageId | 'transfer' | 'tools'; label: string; icon: typeof LayoutGrid }

const NAV: NavEntry[] = [
  { id: 'home', label: '概览', icon: LayoutGrid },
  { id: 'connections', label: '连接管理', icon: Code2 },
  { id: 'transfer', label: '文件传输', icon: ArrowRightLeft },
  { id: 'tools', label: '工具', icon: Wrench },
  { id: 'settings', label: '设置', icon: Settings },
]

const TOOLS: { id: PageId; label: string; desc: string; icon: typeof LayoutGrid }[] = [
  { id: 'commands', label: '快捷命令', desc: '保存常用命令，一键填入终端', icon: SquareTerminal },
  { id: 'keys', label: '密钥管理', desc: '查看本机密钥与指纹', icon: KeyRound },
  { id: 'proxies', label: '代理与隧道', desc: 'SOCKS5、HTTP 与 SSH 隧道', icon: Shield },
  { id: 'sessions', label: '后台会话', desc: '查看仍在运行的长任务', icon: RotateCw },
]

export function Sidebar({
  active,
  mobileOpen = false,
  onNavigate,
  onOpenTransfer,
  onOpenSettings,
  onToast,
  sessionCount = 0,
}: {
  active: PageId | 'transfer'
  onNavigate: (p: PageId) => void
  onOpenTransfer: () => void
  onOpenSettings: () => void
  onToast: (text: string) => void
  sessionCount?: number
  mobileOpen?: boolean
}) {
  const [toolsOpen, setToolsOpen] = useState(false)
  const toolsRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!toolsOpen) return
    function onDown(event: PointerEvent) {
      if (!toolsRef.current?.contains(event.target as Node)) setToolsOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setToolsOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [toolsOpen])

  const toolActive = ['commands', 'keys', 'proxies', 'sessions'].includes(active)

  return (
    <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
      <div className="brand-row">
        <div className="brand-logo" aria-hidden>
          <SquareTerminal size={18} strokeWidth={2.1} />
        </div>
        <span className="brand-name">DebugInSSH</span>
        <span className="brand-version">v1.0.0</span>
      </div>

      <nav className="sidebar-nav" aria-label="主导航">
        {NAV.map(({ id, label, icon: Icon }) => {
          const isActive = id === 'tools' ? toolActive : active === id
          return (
            <div className="nav-wrap" key={id} ref={id === 'tools' ? toolsRef : undefined}>
              <button
                type="button"
                className={`nav-item ${isActive ? 'active' : ''}`}
                onClick={() => {
                  if (id === 'settings') onOpenSettings()
                  else if (id === 'transfer') onOpenTransfer()
                  else if (id === 'tools') setToolsOpen((value) => !value)
                  else onNavigate(id as PageId)
                }}
                title={label}
                aria-expanded={id === 'tools' ? toolsOpen : undefined}
              >
                <Icon size={20} strokeWidth={1.7} />
                <span>{label}</span>
                {id === 'tools' ? (
                  <ChevronRight
                    size={13}
                    className="nav-chevron"
                    style={{ transform: toolsOpen ? 'rotate(90deg)' : undefined }}
                  />
                ) : null}
                {id === 'tools' && sessionCount > 0 ? <span className="nav-count">{sessionCount}</span> : null}
              </button>

              {id === 'tools' && toolsOpen ? (
                <div className="tools-pop" role="menu" aria-label="工具">
                  <div className="tools-pop-head">
                    <span>工具</span>
                    <small>非核心功能收在这里</small>
                  </div>
                  {TOOLS.map(({ id: toolId, label: toolLabel, desc, icon: ToolIcon }) => (
                    <button
                      type="button"
                      key={toolId}
                      className={`tools-item ${active === toolId ? 'active' : ''}`}
                      onClick={() => {
                        setToolsOpen(false)
                        onNavigate(toolId)
                      }}
                    >
                      <span className="tools-item-icon">
                        <ToolIcon size={16} />
                      </span>
                      <span className="tools-item-copy">
                        <b>{toolLabel}</b>
                        <small>{desc}</small>
                      </span>
                      <ChevronRight size={13} className="tools-item-arrow" />
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          )
        })}
      </nav>

      <div className="sidebar-bottom">
        <a
          className="side-link"
          href="https://github.com/MoonRiverHeart/debuginssh"
          target="_blank"
          rel="noreferrer"
          title="GitHub 仓库"
        >
          <Github size={17} strokeWidth={1.7} />
          <span>GitHub</span>
        </a>
        <button
          type="button"
          className="side-version"
          onClick={() => onToast('已是最新版本 · v1.0.0')}
          title="检查更新"
        >
          <span className="dot" />
          v1.0.0 · 已是最新
        </button>
      </div>
    </aside>
  )
}
