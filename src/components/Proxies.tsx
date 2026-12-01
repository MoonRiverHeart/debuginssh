import { useMemo, useState } from 'react'
import { Network, Pencil, Plus, RotateCcw, Search, Shield, Trash2, X } from 'lucide-react'
import type { Connection, ProxyRule } from '../types'
import {
  PROXY_KIND_COLORS,
  PROXY_KIND_LABELS,
  PROXY_KINDS,
  createProxyRule,
  proxyInUseMessage,
  proxyUsageNames,
  updateProxyRule,
  validateProxyInput,
  type ProxyKind,
} from '../mechanics'
import { hasSavedPassword } from '../secrets'
import { EmptyState, StatusDot } from './ui'

type ProxyStatus = 'active' | 'idle'

const KIND_OPTIONS = PROXY_KINDS.map((kind) => ({ kind, label: PROXY_KIND_LABELS[kind] }))

export function Proxies({
  proxies,
  connections,
  onSave,
  onDelete,
  onToast,
}: {
  proxies: ProxyRule[]
  connections: Connection[]
  onSave: (rule: ProxyRule, password?: string) => void
  onDelete: (id: string) => void
  onToast: (t: string) => void
}) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<'all' | ProxyKind>('all')
  const [status, setStatus] = useState<'all' | ProxyStatus>('all')
  const [editing, setEditing] = useState<ProxyRule | null | undefined>(undefined)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return proxies.filter((proxy) => {
      const names = proxyUsageNames(connections, proxy.id)
      const state: ProxyStatus = names.length > 0 ? 'active' : 'idle'
      const inKind = kind === 'all' || proxy.kind === kind
      const inStatus = status === 'all' || state === status
      const haystack = `${proxy.name} ${proxy.host} ${PROXY_KIND_LABELS[proxy.kind]} ${proxy.username ?? ''} ${names.join(' ')}`
      return inKind && inStatus && (!q || haystack.toLowerCase().includes(q))
    })
  }, [connections, kind, proxies, query, status])

  const bound = useMemo(
    () => proxies.reduce((total, proxy) => total + proxyUsageNames(connections, proxy.id).length, 0),
    [connections, proxies],
  )
  const activeFilters = (kind !== 'all' ? 1 : 0) + (status !== 'all' ? 1 : 0) + (query.trim() ? 1 : 0)

  function clearFilters() {
    setQuery('')
    setKind('all')
    setStatus('all')
  }

  function remove(proxy: ProxyRule) {
    /* delete (0x2967f60) refuses while proxy_usage_info has names for the id. */
    const names = proxyUsageNames(connections, proxy.id)
    if (names.length > 0) {
      onToast(proxyInUseMessage(names))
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
            <h1>代理配置</h1>
            <p className="page-heading-sub">
              SOCKS5 与 HTTP CONNECT，按原版 proxies.json 的字段保存。
            </p>
          </div>
        </div>
        <div className="conn-header-actions">
          <label className="search-field conn-search">
            <Search size={17} strokeWidth={1.8} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索名称、主机、用户名或绑定连接..."
              aria-label="筛选代理"
            />
            {query ? (
              <button type="button" className="mini-btn" aria-label="清空" onClick={() => setQuery('')}>
                <X size={14} />
              </button>
            ) : null}
          </label>
          <button type="button" className="btn btn-primary" onClick={() => setEditing(null)}>
            <Plus size={15} /> 新建代理
          </button>
        </div>
      </header>

      <section className="conn-toolbar" aria-label="代理过滤器">
        <div className="conn-group-row" role="group" aria-label="按类型筛选">
          <button
            type="button"
            className={`conn-chip ${kind === 'all' ? 'active' : ''}`}
            onClick={() => setKind('all')}
          >
            全部配置
            <span className="conn-chip-count">{proxies.length}</span>
          </button>
          {KIND_OPTIONS.map((option) => (
            <button
              type="button"
              key={option.kind}
              className={`conn-chip ${kind === option.kind ? 'active' : ''}`}
              onClick={() => setKind(option.kind)}
            >
              {option.label}
              <span className="conn-chip-count">
                {proxies.filter((proxy) => proxy.kind === option.kind).length}
              </span>
            </button>
          ))}
        </div>

        <div className="conn-tool-row">
          <div className="conn-seg" role="group" aria-label="按绑定状态筛选">
            <button type="button" className={status === 'all' ? 'active' : ''} onClick={() => setStatus('all')}>
              全部
            </button>
            <button
              type="button"
              className={status === 'active' ? 'active' : ''}
              onClick={() => setStatus('active')}
            >
              使用中
            </button>
            <button
              type="button"
              className={status === 'idle' ? 'active' : ''}
              onClick={() => setStatus('idle')}
            >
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
                共 <b>{proxies.length}</b> 个配置 · {bound} 个连接已绑定
              </>
            )}
          </span>
        </div>
      </section>

      <div className="conn-scroll">
        {filtered.length === 0 ? (
          proxies.length === 0 ? (
            <EmptyState
              icon={<Shield size={24} />}
              title="还没有代理配置"
              hint="原版只保存 SOCKS5 和 HTTP CONNECT 两种代理；SSH / HTTP 隧道是独立的 tunnels 服务，不在代理类型里。"
              action={
                <button type="button" className="btn btn-primary" onClick={() => setEditing(null)}>
                  <Plus size={14} /> 新建第一个代理
                </button>
              }
            />
          ) : (
            <EmptyState
              icon={<Shield size={24} />}
              title="没有匹配的代理"
              hint="试试更换关键词，或放宽类型与状态筛选。"
              action={
                <button type="button" className="btn btn-ghost" onClick={clearFilters}>
                  <RotateCcw size={14} /> 清除全部筛选
                </button>
              }
            />
          )
        ) : (
          <div className="conn-grid tools-grid">
            {filtered.map((proxy) => {
              const names = proxyUsageNames(connections, proxy.id)
              const state: ProxyStatus = names.length > 0 ? 'active' : 'idle'
              const stored = hasSavedPassword(proxy.id)
              return (
                <article
                  key={proxy.id}
                  className="conn-card tool-card"
                  aria-label={`${proxy.name}，${PROXY_KIND_LABELS[proxy.kind]}`}
                >
                  <div className="conn-card-top">
                    <span
                      className="conn-avatar"
                      style={{
                        color: PROXY_KIND_COLORS[proxy.kind],
                        background: `${PROXY_KIND_COLORS[proxy.kind]}1f`,
                        borderColor: `${PROXY_KIND_COLORS[proxy.kind]}3d`,
                      }}
                    >
                      <Network size={17} strokeWidth={1.8} />
                    </span>
                    <div className="conn-identity">
                      <div className="conn-name">
                        <StatusDot status={state === 'active' ? 'online' : 'idle'} />
                        <span>{proxy.name}</span>
                      </div>
                      <div className="conn-group">{PROXY_KIND_LABELS[proxy.kind]}</div>
                    </div>
                    <span className={`pill tool-pill ${state}`}>
                      {state === 'active' ? '使用中' : '空闲'}
                    </span>
                  </div>

                  <div className="conn-address">
                    <span className="conn-host mono">{proxy.host}</span>
                    <span className="conn-port">:{proxy.port}</span>
                  </div>

                  <div className="conn-meta">
                    <span>{proxy.username ? `用户 ${proxy.username}` : '无认证用户'}</span>
                    <i />
                    <span>{stored ? '密码已保存' : '未保存密码'}</span>
                  </div>

                  <div className="conn-card-foot">
                    <span className="conn-meta">
                      <span>关联 {names.length} 个连接</span>
                    </span>
                    <div className="conn-card-actions">
                      <button
                        type="button"
                        title="编辑"
                        aria-label={`编辑 ${proxy.name}`}
                        onClick={() => setEditing(proxy)}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        className="danger"
                        title={names.length > 0 ? '仍有连接使用，无法删除' : '删除'}
                        aria-label={`删除 ${proxy.name}`}
                        onClick={() => remove(proxy)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </article>
              )
            })}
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
            <b>{PROXY_KINDS.length}</b> 代理类型
          </span>
          <span>
            <b>{bound}</b> 绑定连接
          </span>
        </div>
      </footer>

      {editing !== undefined ? (
        <ProxyDialog
          initial={editing}
          onClose={() => setEditing(undefined)}
          onSave={(rule, password) => {
            onSave(rule, password)
            onToast(editing ? `已更新代理「${rule.name}」` : `已保存代理「${rule.name}」`)
          }}
        />
      ) : null}
    </div>
  )
}


function ProxyDialog({
  initial,
  onSave,
  onClose,
}: {
  initial: ProxyRule | null
  onSave: (rule: ProxyRule, password?: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [kind, setKind] = useState<ProxyKind>(initial?.kind ?? 'socks5')
  const [host, setHost] = useState(initial?.host ?? '')
  const [port, setPort] = useState(initial ? String(initial.port) : '')
  const [username, setUsername] = useState(initial?.username ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  function save() {
    const check = validateProxyInput({ name, kind, host, port, username, password })
    if (!check.ok) {
      setError(check.error)
      return
    }
    const rule = initial
      ? updateProxyRule(initial, check.value)
      : createProxyRule(check.value)
    onSave(rule, check.value.password)
    onClose()
  }

  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dialog" style={{ width: 'min(560px, 94vw)', height: 'auto', maxHeight: '88vh' }} role="dialog" aria-label="代理配置">
        <div className="dialog-header">
          <div className="dialog-logo">
            <Shield size={17} />
          </div>
          <div>
            <div className="dialog-title">{initial ? '编辑代理' : '新建代理'}</div>
            <div className="dialog-title-sub">字段与校验来自原版 services::proxies::save</div>
          </div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>
        <div className="dialog-content" style={{ padding: '22px 24px', overflowY: 'auto' }}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="proxy-name">名称</label>
              <input
                id="proxy-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：公司出口代理"
              />
            </div>
            <div className="field">
              <label htmlFor="proxy-kind">类型</label>
              <select
                id="proxy-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value === 'http' ? 'http' : 'socks5')}
              >
                {KIND_OPTIONS.map((option) => (
                  <option key={option.kind} value={option.kind}>{option.label}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="form-grid" style={{ marginTop: 15 }}>
            <div className="field">
              <label htmlFor="proxy-host">服务器地址</label>
              <input
                id="proxy-host"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="proxy.example.com / 127.0.0.1"
                spellCheck={false}
              />
            </div>
            <div className="field">
              <label htmlFor="proxy-port">端口</label>
              <input
                id="proxy-port"
                type="number"
                inputMode="numeric"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="1–65535"
              />
            </div>
          </div>
          <div className="form-grid" style={{ marginTop: 15 }}>
            <div className="field">
              <label htmlFor="proxy-user">用户名（可选）</label>
              <input
                id="proxy-user"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="留空表示无认证用户"
                autoComplete="off"
              />
            </div>
            <div className="field">
              <label htmlFor="proxy-password">密码（可选）</label>
              <input
                id="proxy-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={initial ? '留空将清除已保存密码' : '留空表示无密码'}
                autoComplete="new-password"
              />
            </div>
          </div>
          <p className="field-hint" style={{ marginTop: 14 }}>
            原版会去掉名称和服务器地址的首尾空白；端口必须是 1–65535。密码不写进
            proxies.json，而是单独加密保存在 proxy-secrets.json。
          </p>
          {error ? (
            <p className="field-hint" role="alert" style={{ color: 'var(--danger, #ff5f57)', marginTop: 10 }}>
              {error}
            </p>
          ) : null}
        </div>
        <div className="dialog-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={save}
            disabled={!name.trim() || !host.trim() || !String(port).trim()}
          >
            保存
          </button>
        </div>
      </div>
    </div>
  )
}

