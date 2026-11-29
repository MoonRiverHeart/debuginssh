import {
  ArrowRight,
  FolderSync,
  History,
  Plus,
  Server,
  SquareTerminal,
} from 'lucide-react'
import type { Connection } from '../types'
import { StatusDot, TypeBadge } from './ui'

export function Home({
  connections,
  historyCount,
  onNewConnection,
  onNavigate,
  onConnect,
  onOpenTransfer,
  onLocalTerminal,
}: {
  connections: Connection[]
  historyCount: number
  onNewConnection: () => void
  onNavigate: (p: 'connections' | 'commands' | 'home') => void
  onConnect: (c: Connection) => void
  onOpenTransfer: () => void
  onLocalTerminal: (showHistory?: boolean) => void
  onToast: (text: string) => void
}) {
  const recent = connections.slice(0, 4)
  const online = connections.filter((c) => c.status === 'online').length

  return (
    <div className="home home-clean">
      <div className="home-inner">
        <section className="home-hero clean">
          <span className="home-kicker">SSH WORKSPACE</span>
          <h1 className="home-title">欢迎使用 DebugInSSH</h1>
          <p className="home-sub">连接服务器、格式化查看日志、搜索命令历史、传输文件。</p>
          <div className="home-actions">
            <button type="button" className="btn btn-light" onClick={onNewConnection}>
              <Plus size={18} />
              新建连接
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => onLocalTerminal(false)}>
              <SquareTerminal size={18} />
              本地终端
            </button>
            <button type="button" className="btn btn-ghost" onClick={onOpenTransfer}>
              <FolderSync size={18} />
              文件传输
            </button>
          </div>
          <div className="home-meta">
            <span><b>{connections.length}</b> 个连接</span>
            <i />
            <span><b>{online}</b> 个在线</span>
            <i />
            <span><b>{historyCount}</b> 条命令历史</span>
          </div>
        </section>

        <section className="home-section home-recent-card">
          <div className="section-head">
            <div>
              <h2 className="section-title">最近连接</h2>
              <p className="section-sub">双击连接卡片，或点右侧的箭头直接进入终端。</p>
            </div>
            <button
              type="button"
              className="section-link"
              onClick={() => onNavigate('connections')}
            >
              全部连接 <ArrowRight size={13} />
            </button>
          </div>
          <div className="recent-list">
            {recent.map((c) => (
              <button type="button" className="recent-row" key={c.id} onClick={() => onConnect(c)}>
                <span className={`recent-avatar ${c.status}`}>
                  <Server size={16} />
                </span>
                <span className="recent-main">
                  <span className="recent-name">
                    <StatusDot status={c.status} />
                    {c.name}
                  </span>
                  <span className="recent-host mono">{c.username}@{c.host}:{c.port}</span>
                </span>
                <TypeBadge type={c.type} />
                <span className="recent-time">{c.lastUsed ?? '从未连接'}</span>
                <ArrowRight size={15} className="recent-arrow" />
              </button>
            ))}
          </div>
        </section>

        <section className="home-tiles" aria-label="快捷入口">
          <button type="button" className="home-tile" onClick={() => onNavigate('commands')}>
            <span className="home-tile-icon"><SquareTerminal size={18} /></span>
            <span className="home-tile-copy">
              <b>快捷命令</b>
              <small>常用命令一键填入终端</small>
            </span>
            <ArrowRight size={14} className="home-tile-arrow" />
          </button>
          <button type="button" className="home-tile" onClick={() => onLocalTerminal(true)}>
            <span className="home-tile-icon"><History size={18} /></span>
            <span className="home-tile-copy">
              <b>命令历史</b>
              <small>搜索输入过的每条命令</small>
            </span>
            <ArrowRight size={14} className="home-tile-arrow" />
          </button>
          <button type="button" className="home-tile" onClick={onOpenTransfer}>
            <span className="home-tile-icon"><FolderSync size={18} /></span>
            <span className="home-tile-copy">
              <b>文件传输</b>
              <small>双栏浏览，勾选后上传下载</small>
            </span>
            <ArrowRight size={14} className="home-tile-arrow" />
          </button>
        </section>

        <footer className="home-footer clean">
          <span>© 2026 DebugInSSH</span>
          <span>MIT Licensed</span>
          <span className="spacer" />
          <span>本地演示数据 · 不会向外部发送任何内容</span>
        </footer>
      </div>
    </div>
  )
}
