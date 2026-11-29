import {
  ArrowRight,
  BookOpen,
  Cloud,
  Code2,
  FolderSync,
  Plus,
  Server,
  SquareTerminal,
  Terminal,
} from 'lucide-react'
import type { Connection } from '../types'
import { StatusDot, TypeBadge } from './ui'

export function Home({
  connections,
  onNewConnection,
  onNavigate,
  onConnect,
  onOpenTransfer,
  onLocalTerminal,
  onToast,
}: {
  connections: Connection[]
  onNewConnection: () => void
  onNavigate: (p: 'connections' | 'commands' | 'home') => void
  onConnect: (c: Connection) => void
  onOpenTransfer: () => void
  onLocalTerminal: () => void
  onToast: (text: string) => void
}) {
  const ssh = connections.filter((c) => c.type === 'SSH/SFTP').length
  const telnet = connections.filter((c) => c.type === 'Telnet').length
  const ftp = connections.filter((c) => c.type === 'FTP').length
  const stats = [
    { label: '总连接数', value: connections.length, icon: Server, color: '#8bbfff' },
    { label: 'SSH / SFTP 连接', value: ssh, icon: Terminal, color: '#34d399' },
    { label: 'Telnet 连接', value: telnet, icon: Code2, color: '#38bdf8' },
    { label: 'FTP 连接', value: ftp, icon: Cloud, color: '#c084fc' },
  ]
  const recent = connections.slice(0, 4)

  return (
    <div className="home">
      <div className="home-inner">
        <section className="home-hero">
          <h1 className="home-title">欢迎使用 DebugInSSH</h1>
          <p className="home-sub">专注 SSH 连接、终端日志与文件传输的轻量工作台，让排查更简单高效。</p>
          <div className="home-actions">
            <button type="button" className="btn btn-light" onClick={onNewConnection}>
              <Plus size={19} />
              新建连接
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => onNavigate('connections')}>
              <Code2 size={19} />
              连接管理器
            </button>
            <button type="button" className="btn btn-ghost" onClick={onLocalTerminal}>
              <SquareTerminal size={19} />
              本地终端
            </button>
          </div>
        </section>

        <section className="home-stats" aria-label="连接统计">
          {stats.map(({ label, value, icon: Icon, color }) => (
            <div className="stat" key={label}>
              <span className="stat-icon" style={{ color }}>
                <Icon size={22} strokeWidth={1.7} />
              </span>
              <div>
                <div className="stat-value" style={{ color: 'var(--text)' }}>
                  {value}
                </div>
                <div className="stat-label">{label}</div>
              </div>
            </div>
          ))}
        </section>

        <section className="home-section">
          <div className="section-head">
            <h2 className="section-title">快速操作</h2>
          </div>
          <div className="quick-grid">
            <button type="button" className="quick-item" onClick={onLocalTerminal}>
              <span className="quick-icon">
                <SquareTerminal size={21} strokeWidth={1.7} />
              </span>
              <span>
                <span className="quick-title">本地终端</span>
                <span className="quick-desc">运行本机 Shell，快速试验命令与日志过滤规则。</span>
              </span>
            </button>
            <button type="button" className="quick-item" onClick={() => onNavigate('commands')}>
              <span className="quick-icon">
                <Terminal size={21} strokeWidth={1.7} />
              </span>
              <span>
                <span className="quick-title">命令管理器</span>
                <span className="quick-desc">管理常用命令模板，一键发送到当前会话。</span>
              </span>
            </button>
            <button type="button" className="quick-item" onClick={() => onNavigate('connections')}>
              <span className="quick-icon">
                <Server size={21} strokeWidth={1.7} />
              </span>
              <span>
                <span className="quick-title">连接管理器</span>
                <span className="quick-desc">按分组管理 SSH、Telnet 与 FTP 连接配置。</span>
              </span>
            </button>
            <button type="button" className="quick-item" onClick={onOpenTransfer}>
              <span className="quick-icon">
                <FolderSync size={21} strokeWidth={1.7} />
              </span>
              <span>
                <span className="quick-title">文件传输</span>
                <span className="quick-desc">双栏浏览本地与远端目录，拖拽上传或下载。</span>
              </span>
            </button>
          </div>
        </section>

        <section className="home-section home-recent" style={{ marginTop: 28 }}>
          <div className="section-head">
            <h2 className="section-title">最近连接</h2>
            <button
              type="button"
              className="section-sub"
              style={{ display: 'flex', alignItems: 'center', gap: 5 }}
              onClick={() => onNavigate('connections')}
            >
              查看全部 <ArrowRight size={12} />
            </button>
          </div>
          <div className="recent-list">
            {recent.map((c) => (
              <button type="button" className="recent-row" key={c.id} onClick={() => onConnect(c)}>
                <span className="recent-name">
                  <StatusDot status={c.status} />
                  {c.name}
                </span>
                <span className="mono" style={{ color: 'var(--text-3)' }}>
                  {c.username}@{c.host}
                </span>
                <span>
                  <TypeBadge type={c.type} />
                </span>
                <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{c.lastUsed ?? '从未连接'}</span>
                <ArrowRight size={15} style={{ color: 'var(--text-3)' }} />
              </button>
            ))}
          </div>
        </section>

        <footer className="home-footer">
          <span>© 2026 DebugInSSH</span>
          <span>MIT Licensed</span>
          <span className="spacer" />
          <span>本地演示数据 · 不会向外部发送任何内容</span>
        </footer>
      </div>
    </div>
  )
}
