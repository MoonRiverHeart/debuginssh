import { useMemo, useState } from 'react'
import {
  Activity,
  Copy,
  KeyRound,
  Network,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Server,
  Shield,
  SquareTerminal,
  Trash2,
  X,
} from 'lucide-react'
import type { BackgroundSession, Connection, ProxyRule, SshKey } from '../types'
import { proxyInUseMessage, proxyUsageCount } from '../mechanics'
import { EmptyState, StatusDot } from './ui'

type ProxyKind = ProxyRule['kind']
type ProxyStatus = ProxyRule['status']

const PROXY_KINDS: { id: 'all' | ProxyKind; label: string }[] = [
  { id: 'all', label: '全部配置' },
  { id: 'SOCKS5', label: 'SOCKS5' },
  { id: 'HTTP CONNECT', label: 'HTTP CONNECT' },
  { id: 'SSH 隧道', label: 'SSH 隧道' },
]

const PROXY_COLORS: Record<ProxyKind, string> = {
  SOCKS5: '#38bdf8',
  'HTTP CONNECT': '#c084fc',
  'SSH 隧道': '#34d399',
}

export function Proxies({
  proxies,
  connections,
  onDelete,
  onToast,
}: {
  proxies: ProxyRule[]
  connections: Connection[]
  onDelete: (id: string) => void
  onToast: (t: string) => void
}) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<'all' | ProxyKind>('all')
  const [status, setStatus] = useState<'all' | ProxyStatus>('all')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return proxies.filter((p) => {
      const inKind = kind === 'all' || p.kind === kind
      const inStatus = status === 'all' || p.status === status
      const hit = !q || `${p.name} ${p.host} ${p.kind} ${p.auth}`.toLowerCase().includes(q)
      return inKind && inStatus && hit
    })
  }, [kind, proxies, query, status])

  const usage = (id: string) => proxyUsageCount(connections, id)
  const activeFilters = (kind !== 'all' ? 1 : 0) + (status !== 'all' ? 1 : 0) + (query.trim() ? 1 : 0)

  function clearFilters() {
    setQuery('')
    setKind('all')
    setStatus('all')
  }

  function remove(proxy: ProxyRule) {
    const used = usage(proxy.id)
    if (used > 0) {
      onToast(proxyInUseMessage(used))
      return
    }
    onDelete(proxy.id)
    onToast(`已删除代理「${proxy.name}」`)
  }

  return (
    <div className="page connections-page tools-page">
      <header className="page-header conn-header">
        <div className="page-heading">
          <span className="page-heading-icon">
            <Shield size={31} strokeWidth={1.6} />
          </span>
          <div>
            <h1>代理与隧道</h1>
            <p className="page-heading-sub">管理 SOCKS5、HTTP CONNECT 与 SSH 隧道。</p>
          </div>
        </div>
        <div className="conn-header-actions">
          <label className="search-field conn-search">
            <Search size={17} strokeWidth={1.8} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索名称、主机或类型..."
              aria-label="筛选代理与隧道"
            />
            {query ? (
              <button type="button" className="mini-btn" aria-label="清空" onClick={() => setQuery('')}>
                <X size={14} />
              </button>
            ) : null}
          </label>
          <button
            type="button"
            className="btn btn-primary conn-new"
            onClick={() => onToast('新建代理或隧道（演示）')}
          >
            <Plus size={16} />
            新建代理
          </button>
        </div>
      </header>

      <section className="conn-toolbar" aria-label="代理过滤器">
        <div className="conn-group-row" role="group" aria-label="按类型筛选">
          {PROXY_KINDS.map((k) => (
            <button
              type="button"
              key={k.id}
              className={`conn-chip ${kind === k.id ? 'active' : ''}`}
              onClick={() => setKind(k.id)}
            >
              {k.label}
              <span className="conn-chip-count">
                {k.id === 'all' ? proxies.length : proxies.filter((p) => p.kind === k.id).length}
              </span>
            </button>
          ))}
        </div>

        <div className="conn-tool-row">
          <div className="conn-seg" role="group" aria-label="按状态筛选">
            <button type="button" className={status === 'all' ? 'active' : ''} onClick={() => setStatus('all')}>
              全部
            </button>
            <button type="button" className={status === 'active' ? 'active' : ''} onClick={() => setStatus('active')}>
              启用中
            </button>
            <button type="button" className={status === 'idle' ? 'active' : ''} onClick={() => setStatus('idle')}>
              空闲
            </button>
          </div>

          <span className="conn-result">
            {activeFilters > 0 ? (
              <>
                显示 <b>{filtered.length}</b> / {proxies.length} 个配置
                <button type="button" className="conn-clear" onClick={clearFilters}>
                  <RotateCcw size={12} /> 清除筛选
                </button>
              </>
            ) : (
              <>
                共 <b>{proxies.length}</b> 个配置 · {kind === 'all' ? '全部类型' : kind}
              </>
            )}
          </span>
        </div>
      </section>

      <div className="conn-scroll">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<Shield size={24} />}
            title="没有匹配的代理或隧道"
            hint="试试更换关键词，或放宽类型与状态筛选。"
            action={
              <button type="button" className="btn btn-ghost" onClick={clearFilters}>
                <RotateCcw size={14} /> 清除全部筛选
              </button>
            }
          />
        ) : (
          <div className="conn-grid tools-grid">
            {filtered.map((p) => (
              <article key={p.id} className="conn-card tool-card" aria-label={`${p.name}，${p.kind}`}>
                <div className="conn-card-top">
                  <span
                    className="conn-avatar"
                    style={{
                      color: PROXY_COLORS[p.kind],
                      background: `${PROXY_COLORS[p.kind]}1f`,
                      borderColor: `${PROXY_COLORS[p.kind]}3d`,
                    }}
                  >
                    {p.kind === 'SSH 隧道' ? <SquareTerminal size={17} strokeWidth={1.8} /> : <Network size={17} strokeWidth={1.8} />}
                  </span>
                  <div className="conn-identity">
                    <div className="conn-name">
                      <StatusDot status={p.status === 'active' ? 'online' : 'idle'} />
                      <span>{p.name}</span>
                    </div>
                    <div className="conn-group">{p.kind}</div>
                  </div>
                  <span className={`pill tool-pill ${p.status}`}>
                    {p.status === 'active' ? '启用中' : '空闲'}
                  </span>
                </div>

                <div className="conn-address">
                  <span className="conn-host mono">{p.host}</span>
                  <span className="conn-port">:{p.port}</span>
                </div>

                <div className="conn-meta">
                  <span>认证 {p.auth}</span>
                  <i />
                  <span>关联 {usage(p.id)} 个连接</span>
                </div>

                <div className="conn-card-foot">
                  <button
                    type="button"
                    className="conn-connect"
                    onClick={() => onToast(`代理「${p.name}」连通性正常（演示）`)}
                  >
                    <Play size={13} fill="currentColor" />
                    测试
                  </button>
                  <div className="conn-card-actions">
                    <button
                      type="button"
                      title="编辑"
                      aria-label={`编辑 ${p.name}`}
                      onClick={() => onToast('代理配置编辑器（演示）')}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      className="danger"
                      title={usage(p.id) > 0 ? '仍有连接使用，无法删除' : '删除'}
                      aria-label={`删除 ${p.name}`}
                      onClick={() => remove(p)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <footer className="page-footer">
        <span>© 2026 DebugInSSH. MIT Licensed.</span>
        <div className="footer-stats">
          <span>
            <b>{proxies.length}</b> 全部配置
          </span>
          <span>
            <b>2</b> 代理类型
          </span>
          <span>
            <b>1</b> 隧道类型
          </span>
        </div>
      </footer>
    </div>
  )
}

export function Keys({ keys, onToast }: { keys: SshKey[]; onToast: (t: string) => void }) {
  const [query, setQuery] = useState('')
  const [type, setType] = useState('all')
  const [usage, setUsage] = useState<'all' | 'used' | 'unused'>('all')

  const types = useMemo(() => {
    const map = new Map<string, number>()
    keys.forEach((k) => map.set(k.type, (map.get(k.type) ?? 0) + 1))
    return [
      { id: 'all', name: '全部密钥', count: keys.length },
      ...Array.from(map.entries()).map(([name, count]) => ({ id: name, name, count })),
    ]
  }, [keys])

  const filtered = keys.filter((k) => {
    const q = query.trim().toLowerCase()
    const inType = type === 'all' || k.type === type
    const inUsage = usage === 'all' || (usage === 'used' ? k.usedBy > 0 : k.usedBy === 0)
    const hit = !q || `${k.name} ${k.fingerprint} ${k.type}`.toLowerCase().includes(q)
    return inType && inUsage && hit
  })

  const activeFilters = (type !== 'all' ? 1 : 0) + (usage !== 'all' ? 1 : 0) + (query.trim() ? 1 : 0)

  function clearFilters() {
    setQuery('')
    setType('all')
    setUsage('all')
  }

  return (
    <div className="page connections-page tools-page">
      <header className="page-header conn-header">
        <div className="page-heading">
          <span className="page-heading-icon" style={{ color: 'var(--success)' }}>
            <KeyRound size={31} strokeWidth={1.6} />
          </span>
          <div>
            <h1>密钥管理器</h1>
            <p className="page-heading-sub">查看本机密钥、指纹与引用情况。</p>
          </div>
        </div>
        <div className="conn-header-actions">
          <label className="search-field conn-search">
            <Search size={17} strokeWidth={1.8} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索名称、类型或指纹..."
              aria-label="筛选密钥"
            />
            {query ? (
              <button type="button" className="mini-btn" aria-label="清空" onClick={() => setQuery('')}>
                <X size={14} />
              </button>
            ) : null}
          </label>
          <button
            type="button"
            className="btn btn-primary conn-new"
            onClick={() => onToast('生成新密钥：演示版不会写入本机密钥库')}
          >
            <Plus size={16} />
            生成密钥
          </button>
        </div>
      </header>

      <section className="conn-toolbar" aria-label="密钥过滤器">
        <div className="conn-group-row" role="group" aria-label="按类型筛选">
          {types.map((t) => (
            <button
              type="button"
              key={t.id}
              className={`conn-chip ${type === t.id ? 'active' : ''}`}
              onClick={() => setType(t.id)}
            >
              {t.name}
              <span className="conn-chip-count">{t.count}</span>
            </button>
          ))}
        </div>

        <div className="conn-tool-row">
          <div className="conn-seg" role="group" aria-label="按引用筛选">
            <button type="button" className={usage === 'all' ? 'active' : ''} onClick={() => setUsage('all')}>
              全部
            </button>
            <button type="button" className={usage === 'used' ? 'active' : ''} onClick={() => setUsage('used')}>
              已引用
            </button>
            <button type="button" className={usage === 'unused' ? 'active' : ''} onClick={() => setUsage('unused')}>
              未引用
            </button>
          </div>

          <span className="conn-result">
            {activeFilters > 0 ? (
              <>
                显示 <b>{filtered.length}</b> / {keys.length} 个密钥
                <button type="button" className="conn-clear" onClick={clearFilters}>
                  <RotateCcw size={12} /> 清除筛选
                </button>
              </>
            ) : (
              <>
                共 <b>{keys.length}</b> 个密钥
              </>
            )}
          </span>
        </div>
      </section>

      <div className="conn-scroll">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<KeyRound size={24} />}
            title="没有匹配的密钥"
            hint="试试更换关键词，或放宽类型与引用筛选。"
            action={
              <button type="button" className="btn btn-ghost" onClick={clearFilters}>
                <RotateCcw size={14} /> 清除全部筛选
              </button>
            }
          />
        ) : (
          <div className="conn-grid tools-grid">
            {filtered.map((k) => (
              <article key={k.id} className="conn-card tool-card" aria-label={`${k.name}，${k.type}`}>
                <div className="conn-card-top">
                  <span
                    className="conn-avatar"
                    style={{ color: 'var(--success)', background: 'var(--success-soft)', borderColor: 'transparent' }}
                  >
                    <KeyRound size={17} strokeWidth={1.8} />
                  </span>
                  <div className="conn-identity">
                    <div className="conn-name">
                      <span>{k.name}</span>
                    </div>
                    <div className="conn-group">本机密钥</div>
                  </div>
                  <span className="type-badge ssh">{k.type}</span>
                </div>

                <code className="tool-code fingerprint" title={k.fingerprint}>
                  {k.fingerprint}
                </code>

                <div className="conn-meta">
                  <span>创建 {k.created}</span>
                  <i />
                  <span>被 {k.usedBy} 个连接引用</span>
                </div>

                <div className="conn-card-foot">
                  <button
                    type="button"
                    className="conn-connect"
                    onClick={() => {
                      navigator.clipboard?.writeText(k.fingerprint).catch(() => undefined)
                      onToast('指纹已复制')
                    }}
                  >
                    <Copy size={13} />
                    复制指纹
                  </button>
                  <div className="conn-card-actions">
                    <button
                      type="button"
                      className="danger"
                      title="删除"
                      aria-label={`删除 ${k.name}`}
                      onClick={() => onToast('密钥已从本机密钥库移除（演示）')}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <footer className="page-footer">
        <span>© 2026 DebugInSSH. MIT Licensed.</span>
        <div className="footer-stats">
          <span>
            <b>{keys.length}</b> 个密钥
          </span>
          <span>ED25519 · 已加密</span>
        </div>
      </footer>
    </div>
  )
}

export function Sessions({ sessions, onToast }: { sessions: BackgroundSession[]; onToast: (t: string) => void }) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'all' | BackgroundSession['status']>('all')
  const [host, setHost] = useState('all')

  const hosts = useMemo(() => Array.from(new Set(sessions.map((s) => s.host))), [sessions])
  const running = sessions.filter((s) => s.status === 'running').length

  const filtered = sessions.filter((s) => {
    const q = query.trim().toLowerCase()
    const inStatus = status === 'all' || s.status === status
    const inHost = host === 'all' || s.host === host
    const hit = !q || `${s.name} ${s.command} ${s.host}`.toLowerCase().includes(q)
    return inStatus && inHost && hit
  })

  const activeFilters = (status !== 'all' ? 1 : 0) + (host !== 'all' ? 1 : 0) + (query.trim() ? 1 : 0)

  function clearFilters() {
    setQuery('')
    setStatus('all')
    setHost('all')
  }

  return (
    <div className="page connections-page tools-page">
      <header className="page-header conn-header">
        <div className="page-heading">
          <span className="page-heading-icon" style={{ color: 'var(--warning)' }}>
            <RotateCw size={31} strokeWidth={1.6} />
          </span>
          <div>
            <h1>后台会话</h1>
            <p className="page-heading-sub">关闭标签页不会中断这里仍在运行的长任务。</p>
          </div>
        </div>
        <div className="conn-header-actions">
          <label className="search-field conn-search">
            <Search size={17} strokeWidth={1.8} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索名称、命令或主机..."
              aria-label="筛选后台会话"
            />
            {query ? (
              <button type="button" className="mini-btn" aria-label="清空" onClick={() => setQuery('')}>
                <X size={14} />
              </button>
            ) : null}
          </label>
          <button
            type="button"
            className="btn btn-primary conn-new"
            onClick={() => onToast('从终端工具栏可以把长任务转入后台')}
          >
            <Plus size={16} />
            新建会话
          </button>
        </div>
      </header>

      <section className="conn-toolbar" aria-label="后台会话过滤器">
        <div className="conn-group-row" role="group" aria-label="按状态筛选">
          <button
            type="button"
            className={`conn-chip ${status === 'all' ? 'active' : ''}`}
            onClick={() => setStatus('all')}
          >
            全部会话
            <span className="conn-chip-count">{sessions.length}</span>
          </button>
          <button
            type="button"
            className={`conn-chip ${status === 'running' ? 'active' : ''}`}
            onClick={() => setStatus('running')}
          >
            运行中
            <span className="conn-chip-count">{running}</span>
          </button>
          <button
            type="button"
            className={`conn-chip ${status === 'idle' ? 'active' : ''}`}
            onClick={() => setStatus('idle')}
          >
            空闲
            <span className="conn-chip-count">{sessions.length - running}</span>
          </button>
        </div>

        <div className="conn-tool-row">
          <div className="conn-seg" role="group" aria-label="按主机筛选">
            <button type="button" className={host === 'all' ? 'active' : ''} onClick={() => setHost('all')}>
              全部主机
            </button>
            {hosts.map((h) => (
              <button
                type="button"
                key={h}
                className={host === h ? 'active' : ''}
                onClick={() => setHost(h)}
              >
                {h}
              </button>
            ))}
          </div>

          <span className="conn-result">
            {activeFilters > 0 ? (
              <>
                显示 <b>{filtered.length}</b> / {sessions.length} 个会话
                <button type="button" className="conn-clear" onClick={clearFilters}>
                  <RotateCcw size={12} /> 清除筛选
                </button>
              </>
            ) : (
              <>
                共 <b>{sessions.length}</b> 个会话 · {running} 个运行中
              </>
            )}
          </span>
        </div>
      </section>

      <div className="conn-scroll">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<RotateCw size={24} />}
            title="没有匹配的后台会话"
            hint="试试更换关键词，或放宽状态与主机筛选。"
            action={
              <button type="button" className="btn btn-ghost" onClick={clearFilters}>
                <RotateCcw size={14} /> 清除全部筛选
              </button>
            }
          />
        ) : (
          <div className="conn-grid tools-grid">
            {filtered.map((s) => (
              <article key={s.id} className="conn-card tool-card" aria-label={`${s.name}，${s.host}`}>
                <div className="conn-card-top">
                  <span
                    className="conn-avatar"
                    style={{ color: 'var(--warning)', background: 'var(--warning-soft)', borderColor: 'transparent' }}
                  >
                    <Activity size={17} strokeWidth={1.8} />
                  </span>
                  <div className="conn-identity">
                    <div className="conn-name">
                      <StatusDot status={s.status === 'running' ? 'online' : 'idle'} />
                      <span>{s.name}</span>
                    </div>
                    <div className="conn-group">
                      <Server size={11} /> {s.host}
                    </div>
                  </div>
                  <span className={`pill tool-pill ${s.status}`}>{s.uptime}</span>
                </div>

                <code className="tool-code" title={s.command}>
                  {s.command}
                </code>

                <div className="conn-meta">
                  <span>启动于 {s.started}</span>
                  <i />
                  <span>{s.status === 'running' ? '运行中' : '空闲'}</span>
                </div>

                <div className="conn-card-foot">
                  <button
                    type="button"
                    className="conn-connect"
                    onClick={() => onToast('后台输出：最近 200 行已载入（演示）')}
                  >
                    <Play size={13} fill="currentColor" />
                    查看输出
                  </button>
                  <div className="conn-card-actions">
                    <button
                      type="button"
                      className="danger"
                      title="停止"
                      aria-label={`停止 ${s.name}`}
                      onClick={() => onToast('后台会话已停止（演示）')}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <footer className="page-footer">
        <span>© 2026 DebugInSSH. MIT Licensed.</span>
        <div className="footer-stats">
          <span>
            <b>{sessions.length}</b> 个会话
          </span>
          <span>{running} 个运行中</span>
        </div>
      </footer>
    </div>
  )
}
