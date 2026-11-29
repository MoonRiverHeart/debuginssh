import {
  ArrowRightLeft,
  Code2,
  Github,
  KeyRound,
  LayoutGrid,
  RotateCw,
  Settings,
  Shield,
  SquareTerminal,
  Terminal,
} from 'lucide-react'
import type { PageId } from '../types'

type NavEntry = { id: PageId | 'transfer'; label: string; icon: typeof LayoutGrid }

const NAV: NavEntry[] = [
  { id: 'home', label: '概览', icon: LayoutGrid },
  { id: 'connections', label: '连接管理器', icon: Code2 },
  { id: 'proxies', label: '代理与隧道', icon: Shield },
  { id: 'commands', label: '命令管理器', icon: SquareTerminal },
  { id: 'keys', label: '密钥管理器', icon: KeyRound },
  { id: 'sessions', label: '后台会话', icon: RotateCw },
  { id: 'transfer', label: '文件传输', icon: ArrowRightLeft },
  { id: 'settings', label: '设置', icon: Settings },
]

export function Sidebar({
  active,
  mobileOpen = false,
  onNavigate,
  onOpenTransfer,
  onOpenSettings,
  onToast,
}: {
  active: PageId | 'transfer'
  onNavigate: (p: PageId) => void
  onOpenTransfer: () => void
  onOpenSettings: () => void
  onToast: (text: string) => void
  sessionCount?: number
  mobileOpen?: boolean
}) {
  return (
    <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
      <div className="brand-row">
        <div className="brand-logo" aria-hidden>
          <Terminal size={18} strokeWidth={2.1} />
        </div>
        <span className="brand-name">DebugInSSH</span>
        <span className="brand-version">v1.0.0</span>
      </div>

      <nav className="sidebar-nav" aria-label="主导航">
        {NAV.map(({ id, label, icon: Icon }) => {
          const isActive = active === id
          return (
            <button
              key={id}
              type="button"
              className={`nav-item ${isActive ? 'active' : ''}`}
              onClick={() => {
                if (id === 'settings') onOpenSettings()
                else if (id === 'transfer') onOpenTransfer()
                else onNavigate(id as PageId)
              }}
              title={label}
            >
              <Icon size={20} strokeWidth={1.7} />
              <span>{label}</span>
            </button>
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
          className="update-card"
          onClick={() => onToast('已是最新版本 · v1.0.0')}
          title="检查更新"
        >
          <span className="dot" />
          <span>已是最新版本</span>
        </button>
      </div>
    </aside>
  )
}
