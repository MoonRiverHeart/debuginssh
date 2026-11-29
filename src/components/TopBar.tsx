import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ChevronsLeft,
  ChevronsRight,
  Download,
  FilePlus2,
  FolderSync,
  LayoutGrid,
  Maximize2,
  Minus,
  Menu,
  MonitorDown,
  Moon,
  Plus,
  RotateCw,
  Settings,
  Sun,
  Terminal,
  Upload,
  X,
} from 'lucide-react'
import { MenuCheck } from './ui'

type MenuKey = 'file' | 'view' | 'window' | null

export interface TopBarProps {
  overviewActive: boolean
  theme: 'dark' | 'light'
  collapsed: boolean
  onToggleSidebar: () => void
  onHome: () => void
  onNewConnection: () => void
  onOpenTransfer: () => void
  onOpenCommands: () => void
  onOpenSettings: () => void
  onToggleTheme: () => void
  onAddTab: () => void
  onCloseTab: () => void
  onMinimize: () => void
  onMaximize: () => void
  onClose: () => void
  onInstall: () => void
  onToggleMobileNav: () => void
  onToast: (text: string) => void
}

export function TopBar(props: TopBarProps) {
  const [menu, setMenu] = useState<MenuKey>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setMenu(null)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenu(null)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  const close = () => setMenu(null)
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

  return (
    <div className="titlebar" ref={rootRef}>
      <button type="button" className="win-btn mobile-menu-btn" aria-label="打开导航" onClick={props.onToggleMobileNav}>
        <Menu size={18} />
      </button>
      <button
        type="button"
        className={`topnav-item ${props.overviewActive ? 'active' : ''}`}
        aria-current={props.overviewActive ? 'page' : undefined}
        onClick={props.onHome}
        title="概览"
      >
        <LayoutGrid size={14} strokeWidth={1.8} />
        <span>概览</span>
      </button>
      <span className="titlebar-sep" aria-hidden />
      <div className="menu-root">
        <button
          type="button"
          className={`menu-trigger ${menu === 'file' ? 'open' : ''}`}
          onClick={() => setMenu(menu === 'file' ? null : 'file')}
        >
          文件
        </button>
        {menu === 'file' ? (
          <div className="menu-dropdown">
            {item('新建连接', <Plus size={14} />, props.onNewConnection, 'Ctrl N')}
            {item('打开文件传输', <FolderSync size={14} />, props.onOpenTransfer, 'Ctrl ⇧ F')}
            {item('新建快捷命令', <Terminal size={14} />, props.onOpenCommands, 'Ctrl K')}
            <div className="menu-sep" />
            {item('导入连接…', <Download size={14} />, () => props.onToast('导入连接：网页演示版使用内置示例数据'))}
            {item('导出连接…', <Upload size={14} />, () => props.onToast('已导出 8 个连接（演示）'))}
            <div className="menu-sep" />
            {item('安装到桌面', <MonitorDown size={14} />, props.onInstall)}
            {item('设置', <Settings size={14} />, props.onOpenSettings, 'Ctrl ,')}
            {item('关闭窗口', <X size={14} />, props.onClose, 'Alt F4')}
          </div>
        ) : null}
      </div>

      <div className="menu-root">
        <button
          type="button"
          className={`menu-trigger ${menu === 'view' ? 'open' : ''}`}
          onClick={() => setMenu(menu === 'view' ? null : 'view')}
        >
          视图
        </button>
        {menu === 'view' ? (
          <div className="menu-dropdown">
            <button type="button" className="menu-item" onClick={() => { close(); props.onToggleSidebar() }}>
              <span style={{ width: 16 }}>{props.collapsed ? <ChevronsRight size={14} /> : <ChevronsLeft size={14} />}</span>
              <span>{props.collapsed ? '展开侧栏' : '收起侧栏'}</span>
              <span className="shortcut">Ctrl B</span>
            </button>
            <button type="button" className="menu-item" onClick={() => { close(); props.onToggleTheme() }}>
              <span style={{ width: 16 }}>{props.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}</span>
              <span>{props.theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}</span>
            </button>
            <button type="button" className="menu-item" onClick={() => { close(); props.onOpenSettings() }}>
              <span style={{ width: 16 }}><Settings size={14} /></span>
              <span>外观与主题</span>
            </button>
            <div className="menu-sep" />
            <div className="menu-item" style={{ cursor: 'default', color: 'var(--text-3)' }}>
              <span style={{ width: 16 }}><MenuCheck on={!props.collapsed} /></span>
              <span>显示侧边导航</span>
            </div>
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
          className={`menu-trigger ${menu === 'window' ? 'open' : ''}`}
          onClick={() => setMenu(menu === 'window' ? null : 'window')}
        >
          窗口
        </button>
        {menu === 'window' ? (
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

      <div className="titlebar-drag" />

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
    </div>
  )
}
