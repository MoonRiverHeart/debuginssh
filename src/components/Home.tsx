import type { ReactNode } from 'react'
import {
  Activity,
  ArrowRight,
  BookOpen,
  Command,
  FolderSync,
  History,
  Layers,
  PlugZap,
  Plus,
  Server,
  SquareTerminal,
} from 'lucide-react'
import type { Connection } from '../types'
import {
  formatLastUsedAt,
  MONITORING_METRIC_LABELS,
  MONITORING_METRIC_ORDER,
  sortConnectionsByRecent,
  type MonitoringSettings,
  type OverviewPreferences,
  type OverviewSection,
} from '../mechanics'
import { connectionPortLabel } from '../features'
import { StatusDot, TypeBadge } from './ui'
import type { BridgeState } from './BridgeDialog'

const DOCS_URL = 'https://github.com/MoonRiverHeart/debuginssh#readme'

export function Home({
  connections,
  historyCount,
  monitoring,
  overview,
  onNewConnection,
  onNavigate,
  onConnect,
  onOpenTransfer,
  onLocalTerminal,
  onOpenBridge,
  bridge,
}: {
  connections: Connection[]
  historyCount: number
  monitoring: MonitoringSettings
  overview: OverviewPreferences
  onNewConnection: () => void
  onNavigate: (p: 'connections' | 'commands' | 'home') => void
  onConnect: (c: Connection) => void
  onOpenTransfer: () => void
  onLocalTerminal: (showHistory?: boolean) => void
  onOpenBridge: () => void
  bridge: BridgeState | null
  onToast: (text: string) => void
}) {
  /* touch_profile (0x215fab0) orders the native 最近连接 by lastUsedAt; the
     native profile list itself is kept in `order` (epoch ms). */
  const recent = sortConnectionsByRecent(connections).slice(0, 4)
  const online = connections.filter((c) => c.status === 'online').length
  const groupCount = new Set(connections.map((c) => c.group)).size

  function renderSection(id: OverviewSection): ReactNode {
    if (id === 'stats') {
      return (
        <section className="home-section home-stats-section" key={id}>
          <div className="home-stats-row">
            <div className="home-stat">
              <span className="home-stat-icon"><Server size={18} /></span>
              <span className="home-stat-copy">
                <b>{connections.length}</b>
                <small>总连接数</small>
              </span>
            </div>
            <div className="home-stat">
              <span className="home-stat-icon online"><Activity size={18} /></span>
              <span className="home-stat-copy">
                <b>{online}</b>
                <small>在线连接</small>
              </span>
            </div>
            <div className="home-stat">
              <span className="home-stat-icon"><Layers size={18} /></span>
              <span className="home-stat-copy">
                <b>{groupCount}</b>
                <small>连接分组</small>
              </span>
            </div>
            <div className="home-stat">
              <span className="home-stat-icon"><History size={18} /></span>
              <span className="home-stat-copy">
                <b>{historyCount}</b>
                <small>命令历史</small>
              </span>
            </div>
          </div>
          <div className={`home-monitor-note ${monitoring.enabled ? '' : 'off'}`}>
            <Activity size={13} />
            <b>资源监控</b>
            {monitoring.enabled ? (
              <>
                <span>每 {monitoring.intervalSeconds}s</span>
                <span className="home-monitor-metrics">
                  {monitoring.metrics.length}/{MONITORING_METRIC_ORDER.length} 项 ·{' '}
                  {monitoring.metrics.slice(0, 4).map((metric) =>
                    MONITORING_METRIC_LABELS[metric as keyof typeof MONITORING_METRIC_LABELS] ?? metric,
                  ).join(' / ')}
                </span>
              </>
            ) : (
              <span>已关闭</span>
            )}
          </div>
        </section>
      )
    }

    if (id === 'recent') {
      return (
        <section className="home-section home-recent-card" key={id}>
          <div className="section-head">
            <h2 className="section-title">最近连接</h2>
            <button
              type="button"
              className="section-link"
              onClick={() => onNavigate('connections')}
            >
              全部连接 <ArrowRight size={13} />
            </button>
          </div>
          <div className="recent-grid">
            {recent.length === 0 ? (
              <div className="recent-empty">
                还没有连接。点击上方「新建连接」添加第一台服务器。
              </div>
            ) : null}
            {recent.map((c) => (
              <button
                type="button"
                className={`recent-card ${c.status}`}
                key={c.id}
                onClick={() => onConnect(c)}
                title={`连接 ${c.name}`}
              >
                <span className="recent-card-top">
                  <span className={`recent-avatar ${c.status}`}>
                    <Server size={16} />
                  </span>
                  <span className="recent-card-name">
                    <StatusDot status={c.status} />
                    {c.name}
                  </span>
                  <ArrowRight size={14} className="recent-arrow" />
                </span>
                <span className="recent-host mono">{c.username}@{c.host}:{connectionPortLabel(c.type, c.port)}</span>
                <span className="recent-card-foot">
                  <TypeBadge type={c.type} />
                  <span className="recent-time">
                    {c.lastUsedAt ? formatLastUsedAt(c.lastUsedAt) : c.lastUsed ?? '从未连接'}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )
    }

    if (id === 'allConnections') {
      if (connections.length === 0) return null
      return (
        <section className="home-section home-all-card" key={id}>
          <div className="section-head">
            <h2 className="section-title">全部连接</h2>
            <span className="section-sub">{connections.length} 个连接</span>
            <button
              type="button"
              className="section-link"
              onClick={() => onNavigate('connections')}
            >
              管理 <ArrowRight size={13} />
            </button>
          </div>
          <div className="home-conn-chips">
            {connections.map((c) => (
              <button
                type="button"
                className={`home-conn-chip ${c.status}`}
                key={c.id}
                onClick={() => onConnect(c)}
                title={`连接 ${c.name}`}
              >
                <StatusDot status={c.status} />
                <span className="home-conn-name">{c.name}</span>
                <small className="mono">{c.host}</small>
              </button>
            ))}
          </div>
        </section>
      )
    }

    return (
      <section className="home-section home-quick-card" key={id}>
        <div className="section-head">
          <h2 className="section-title">快速操作</h2>
          <span className="section-sub">常用入口</span>
        </div>
        <div className="home-quick-grid">
          <button type="button" className="home-tile" onClick={() => onLocalTerminal(false)}>
            <span className="home-tile-icon"><SquareTerminal size={18} /></span>
            <span className="home-tile-copy">
              <b>本地终端</b>
              <small>运行本机 Shell，以及常用的 CLI 工具</small>
            </span>
            <ArrowRight size={14} className="home-tile-arrow" />
          </button>
          <button type="button" className="home-tile" onClick={() => onNavigate('commands')}>
            <span className="home-tile-icon"><Command size={18} /></span>
            <span className="home-tile-copy">
              <b>命令管理器</b>
              <small>管理你的快捷命令模板</small>
            </span>
            <ArrowRight size={14} className="home-tile-arrow" />
          </button>
          <button type="button" className="home-tile" onClick={() => onNavigate('connections')}>
            <span className="home-tile-icon"><Server size={18} /></span>
            <span className="home-tile-copy">
              <b>连接管理器</b>
              <small>管理所有连接配置</small>
            </span>
            <ArrowRight size={14} className="home-tile-arrow" />
          </button>
          <button
            type="button"
            className="home-tile"
            onClick={() => window.open(DOCS_URL, '_blank', 'noopener,noreferrer')}
          >
            <span className="home-tile-icon"><BookOpen size={18} /></span>
            <span className="home-tile-copy">
              <b>查看文档</b>
              <small>获取使用帮助和指南</small>
            </span>
            <ArrowRight size={14} className="home-tile-arrow" />
          </button>
        </div>
      </section>
    )
  }

  return (
    <div className="home home-clean">
      <div className="home-inner">
        <section className="home-hero clean">
          <h1 className="home-title">欢迎使用 DebugInSSH</h1>
          <p className="home-sub">强大的终端管理工具，让远程连接更简单高效</p>
          <div className="home-actions">
            <button type="button" className="btn btn-light home-action" onClick={onNewConnection}>
              <Plus size={20} />
              新建连接
            </button>
            <button type="button" className="btn btn-ghost home-action" onClick={() => onNavigate('connections')}>
              <PlugZap size={20} />
              连接管理器
            </button>
            <button type="button" className="btn btn-ghost home-action" onClick={() => onLocalTerminal(false)}>
              <SquareTerminal size={20} />
              本地终端
            </button>
            <button type="button" className="btn btn-ghost home-action" onClick={onOpenTransfer}>
              <FolderSync size={20} />
              文件传输
            </button>
          </div>
          {bridge ? (
            <button type="button" className={`home-bridge ${bridge}`} onClick={onOpenBridge}>
              <span className="home-bridge-dot" />
              <PlugZap size={16} />
              <span className="home-bridge-copy">
                <b>
                  {bridge === 'online'
                    ? '本地连接服务已就绪'
                    : bridge === 'checking'
                      ? '正在检测本地连接服务…'
                      : '网页版需要一键启动本地服务'}
                </b>
                <small>
                  {bridge === 'online'
                    ? '现在可以登录真实服务器、执行命令和传文件'
                    : '第一次下载一次，之后随电脑启动，网页会自动连上'}
                </small>
              </span>
              <ArrowRight size={15} className="home-bridge-arrow" />
            </button>
          ) : null}
        </section>

        {overview.order.map((id) => (overview.visible[id] ? renderSection(id) : null))}
      </div>
    </div>
  )
}
