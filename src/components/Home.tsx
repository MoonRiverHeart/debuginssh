import {
  Activity,
  ArrowRight,
  FolderSync,
  History,
  Layers,
  Plus,
  Server,
  SquareTerminal,
} from 'lucide-react'
import type { Connection } from '../types'
import {
  MONITORING_METRIC_LABELS,
  MONITORING_METRIC_ORDER,
  type MonitoringSettings,
} from '../mechanics'
import { StatusDot, TypeBadge } from './ui'

export function Home({
  connections,
  historyCount,
  monitoring,
  onNewConnection,
  onNavigate,
  onConnect,
  onOpenTransfer,
  onLocalTerminal,
}: {
  connections: Connection[]
  historyCount: number
  monitoring: MonitoringSettings
  onNewConnection: () => void
  onNavigate: (p: 'connections' | 'commands' | 'home') => void
  onConnect: (c: Connection) => void
  onOpenTransfer: () => void
  onLocalTerminal: (showHistory?: boolean) => void
  onToast: (text: string) => void
}) {
  const recent = connections.slice(0, 4)
  const online = connections.filter((c) => c.status === 'online').length
  const groupCount = new Set(connections.map((c) => c.group)).size

  return (
    <div className="home home-clean">
      <div className="home-inner">
        <section className="home-hero clean">
          <h1 className="home-title">欢迎使用 DebugInSSH</h1>
          <div className="home-actions">
            <button type="button" className="btn btn-light home-action" onClick={onNewConnection}>
              <Plus size={20} />
              新建连接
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

        <section className="home-section home-recent-card">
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
                <span className="recent-host mono">{c.username}@{c.host}:{c.port}</span>
                <span className="recent-card-foot">
                  <TypeBadge type={c.type} />
                  <span className="recent-time">{c.lastUsed ?? '从未连接'}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
