import { useMemo, useState } from 'react'
import {
  Activity,
  Copy,
  Folder,
  KeyRound,
  Network,
  Pencil,
  Play,
  Plus,
  RotateCw,
  Server,
  Shield,
  SquareTerminal,
  Trash2,
} from 'lucide-react'
import type { BackgroundSession, ProxyRule, SshKey } from '../types'
import { GROUPS } from '../data'
import { EmptyState, SearchField, StatusDot } from './ui'

export function Proxies({ proxies, onToast }: { proxies: ProxyRule[]; onToast: (t: string) => void }) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('all')
  const filtered = useMemo(
    () =>
      proxies.filter((p) => {
        const inGroup = group === 'all' || (group === 'socks' ? p.kind === 'SOCKS5' : group === 'http' ? p.kind === 'HTTP CONNECT' : p.kind === 'SSH 隧道')
        const hit = !query || `${p.name} ${p.host} ${p.kind}`.toLowerCase().includes(query.toLowerCase())
        return inGroup && hit
      }),
    [group, proxies, query],
  )
  return (
    <div className="page" style={{ position: 'relative' }}>
      <header className="page-header">
        <div className="page-heading">
          <span className="page-heading-icon"><Shield size={31} strokeWidth={1.6} /></span>
          <div><h1>代理与隧道</h1></div>
        </div>
        <SearchField value={query} onChange={setQuery} placeholder="筛选代理与隧道..." />
      </header>
      <div className="split-card">
        <aside className="group-panel">
          {[
            { id: 'all', name: '全部配置', icon: Shield, count: proxies.length },
            { id: 'socks', name: 'SOCKS5 代理', icon: Network, count: proxies.filter((p) => p.kind === 'SOCKS5').length },
            { id: 'http', name: 'HTTP CONNECT 代理', icon: Server, count: proxies.filter((p) => p.kind === 'HTTP CONNECT').length },
            { id: 'ssh', name: 'SSH 隧道', icon: SquareTerminal, count: proxies.filter((p) => p.kind === 'SSH 隧道').length },
            { id: 'http-tunnel', name: 'HTTP 隧道', icon: RotateCw, count: 0 },
          ].map(({ id, name, icon: Icon, count }) => (
            <button type="button" key={id} className={`group-item ${group === id ? 'active' : ''}`} onClick={() => setGroup(id)}>
              <Icon size={18} strokeWidth={1.7} />
              {name}
              <span className="group-count">{count}</span>
            </button>
          ))}
        </aside>
        <section className="table-panel">
          {filtered.length === 0 ? (
            <EmptyState icon={<Shield size={24} />} title="暂无代理或隧道配置" hint="点击右下角的 + 新建代理或 SSH 隧道" />
          ) : (
            <table className="data-table">
              <colgroup>
                <col style={{ width: '23%' }} />
                <col style={{ width: '24%' }} />
                <col style={{ width: 80 }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: '14%' }} />
                <col style={{ width: 90 }} />
                <col style={{ width: 100 }} />
              </colgroup>
              <thead>
                <tr><th>名称</th><th>主机</th><th>端口</th><th>认证</th><th>代理类型</th><th>关联连接</th><th style={{ textAlign: 'right' }}>操作</th></tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <tr key={p.id}>
                    <td className="cell-name"><div className="name-row"><span className={`status-dot ${p.status === 'active' ? 'online' : 'idle'}`} />{p.name}</div></td>
                    <td className="mono">{p.host}</td>
                    <td className="mono">{p.port}</td>
                    <td>{p.auth}</td>
                    <td><span className="type-badge ssh">{p.kind}</span></td>
                    <td>{p.connections} 个</td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="row-action" title="编辑" aria-label="编辑" onClick={() => onToast('代理配置编辑器（演示）')}><Pencil size={14} /></button>
                        <button type="button" className="row-action danger" title="删除" aria-label="删除" onClick={() => onToast('已删除代理规则（演示）')}><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
      <footer className="page-footer">
        <span>© 2026 DebugInSSH. MIT Licensed.</span>
        <div className="footer-stats"><span><b>{proxies.length}</b> 全部配置</span><span><b>2</b> 代理类型</span><span><b>1</b> 隧道类型</span></div>
      </footer>
      <button type="button" className="fab" aria-label="新建代理或隧道" onClick={() => onToast('新建代理或隧道（演示）')}><Plus size={26} strokeWidth={1.8} /></button>
    </div>
  )
}

export function Keys({ keys, onToast }: { keys: SshKey[]; onToast: (t: string) => void }) {
  const [query, setQuery] = useState('')
  const filtered = keys.filter((k) => !query || `${k.name} ${k.fingerprint}`.toLowerCase().includes(query.toLowerCase()))
  return (
    <div className="page" style={{ position: 'relative' }}>
      <header className="page-header">
        <div className="page-heading">
          <span className="page-heading-icon" style={{ color: 'var(--success)' }}><KeyRound size={31} strokeWidth={1.6} /></span>
          <div><h1>密钥管理器</h1></div>
        </div>
        <SearchField value={query} onChange={setQuery} placeholder="筛选密钥..." />
      </header>
      <div className="split-card" style={{ display: 'block' }}>
        <div className="table-panel" style={{ height: '100%' }}>
          <table className="data-table">
            <colgroup>
              <col style={{ width: '24%' }} />
              <col style={{ width: 100 }} />
              <col style={{ width: '34%' }} />
              <col style={{ width: 120 }} />
              <col style={{ width: 90 }} />
              <col style={{ width: 100 }} />
            </colgroup>
            <thead><tr><th>名称</th><th>类型</th><th>指纹</th><th>创建时间</th><th>被引用</th><th style={{ textAlign: 'right' }}>操作</th></tr></thead>
            <tbody>
              {filtered.map((k) => (
                <tr key={k.id}>
                  <td className="cell-name"><div className="name-row"><KeyRound size={14} color="var(--success)" />{k.name}</div></td>
                  <td><span className="type-badge ssh">{k.type}</span></td>
                  <td className="mono" style={{ color: 'var(--text-3)' }}>{k.fingerprint}</td>
                  <td className="mono">{k.created}</td>
                  <td>{k.usedBy} 个连接</td>
                  <td>
                    <div className="row-actions">
                      <button type="button" className="row-action" title="复制指纹" aria-label="复制指纹" onClick={() => { navigator.clipboard?.writeText(k.fingerprint).catch(() => undefined); onToast('指纹已复制') }}><Copy size={14} /></button>
                      <button type="button" className="row-action danger" title="删除" aria-label="删除" onClick={() => onToast('密钥已从本机密钥库移除（演示）')}><Trash2 size={14} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 ? <EmptyState icon={<KeyRound size={24} />} title="没有匹配的密钥" /> : null}
        </div>
      </div>
      <footer className="page-footer">
        <span>© 2026 DebugInSSH. MIT Licensed.</span>
        <div className="footer-stats"><span><b>{keys.length}</b> 个密钥</span><span>ED25519 · 已加密</span></div>
      </footer>
      <button type="button" className="fab" aria-label="生成密钥" onClick={() => onToast('生成新密钥：演示版不会写入本机密钥库')}><Plus size={26} strokeWidth={1.8} /></button>
    </div>
  )
}

export function Sessions({ sessions, onToast }: { sessions: BackgroundSession[]; onToast: (t: string) => void }) {
  return (
    <div className="page" style={{ position: 'relative' }}>
      <header className="page-header">
        <div className="page-heading">
          <span className="page-heading-icon" style={{ color: 'var(--warning)' }}><RotateCw size={31} strokeWidth={1.6} /></span>
          <div><h1>后台会话</h1></div>
        </div>
        <SearchField value="" onChange={() => undefined} placeholder="筛选后台会话..." />
      </header>
      <div className="split-card" style={{ display: 'block' }}>
        <div className="table-panel" style={{ height: '100%' }}>
          <table className="data-table">
            <colgroup><col style={{ width: '24%' }} /><col style={{ width: '36%' }} /><col style={{ width: '14%' }} /><col style={{ width: 100 }} /><col style={{ width: 120 }} /></colgroup>
            <thead><tr><th>名称</th><th>命令</th><th>主机</th><th>已运行</th><th style={{ textAlign: 'right' }}>操作</th></tr></thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td className="cell-name"><div className="name-row"><StatusDot status={s.status === 'running' ? 'online' : 'idle'} />{s.name}</div><div className="name-meta">启动于 {s.started}</div></td>
                  <td><code className="command-code">{s.command}</code></td>
                  <td className="mono">{s.host}</td>
                  <td><span className="pill"><Activity size={11} />{s.uptime}</span></td>
                  <td>
                    <div className="row-actions">
                      <button type="button" className="row-action" title="查看输出" aria-label="查看输出" onClick={() => onToast('后台输出：最近 200 行已载入（演示）')}><Play size={14} /></button>
                      <button type="button" className="row-action danger" title="停止" aria-label="停止" onClick={() => onToast('后台会话已停止（演示）')}><Trash2 size={14} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {sessions.length === 0 ? <EmptyState icon={<RotateCw size={24} />} title="没有正在运行的后台会话" /> : null}
        </div>
      </div>
      <footer className="page-footer">
        <span>© 2026 DebugInSSH. MIT Licensed.</span>
        <div className="footer-stats"><span><b>{sessions.length}</b> 个会话</span><span>关闭标签页不会中断后台任务</span></div>
      </footer>
      <button type="button" className="fab" aria-label="新建后台会话" onClick={() => onToast('从终端工具栏可以把长任务转入后台')}><Plus size={26} strokeWidth={1.8} /></button>
    </div>
  )
}
