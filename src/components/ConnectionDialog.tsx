import { useEffect, useState } from 'react'
import {
  Check,
  ChevronDown,
  KeyRound,
  LockKeyhole,
  Network,
  Server,
  ShieldCheck,
  X,
} from 'lucide-react'
import type { Connection, ProxyRule } from '../types'
import {
  CONNECTION_DEFAULT_GROUP,
  DEVICE_MODES,
  DEVICE_MODE_LABELS,
  hasProxyJumpConflict,
  initialRemotePath,
  MAX_JUMP_HOSTS,
  MONITORING_DEFAULT_INTERVAL_SECONDS,
  MONITORING_DEFAULT_METRICS,
  MONITORING_METRIC_ORDER,
  monitoringEnabledForProfile,
  normalizeDeviceMode,
  normalizeJumpHost,
  parseJumpHosts,
  PROXY_JUMP_CONFLICT_MESSAGE,
  PROXY_KIND_LABELS,
  RECONNECT_MODE_DEFAULT,
} from '../mechanics'
import {
  connectionAuthMode,
  connectionPortLabel,
  looksLikeSshService,
  normalizeStoredPort,
  resolveConnectionPort,
} from '../features'
import { backend, canConnect, errorText, telnetSupported } from '../api'
import { loadState } from '../storage'
import { TypeBadge } from './ui'

const TYPE_OPTIONS: { value: Connection['type']; label: string; desc: string; icon: typeof Server }[] = [
  { value: 'SSH/SFTP', label: 'SSH / SFTP', desc: '安全终端与文件传输', icon: ShieldCheck },
  { value: 'Telnet', label: 'Telnet', desc: '传统远程终端', icon: Network },
  { value: 'FTP', label: 'FTP', desc: '经典文件传输', icon: Server },
]

function makeInitial(initial: Connection | null): Connection {
  return (
    initial ?? {
      id: `c-${Date.now()}`,
      name: '',
      host: '',
      /* Settings → 默认端口 may be 0, meaning the protocol default (#27). */
      port: normalizeStoredPort(loadState('defaultPort', 22)),
      username: 'deploy',
      type: 'SSH/SFTP',
      group: CONNECTION_DEFAULT_GROUP,
      note: '',
      /* initial_remote_path_for_profile (0x1e53200): a saved global default
         seeds the profile; blank means the native per-type path. */
      remotePath: initialRemotePath('SSH/SFTP', loadState('defaultRemotePath', '')),
      auth: 'key',
      keyPath: '~/.ssh/id_ed25519',
      status: 'idle',
      color: '#34d399',
    }
  )
}

export function ConnectionDialog({
  initial,
  groups,
  proxies,
  onSave,
  onClose,
  onToast,
}: {
  initial: Connection | null
  groups: { id: string; name: string }[]
  proxies: ProxyRule[]
  onSave: (c: Connection) => void
  onClose: () => void
  onToast: (text: string) => void
}) {
  const [form, setForm] = useState<Connection>(() => makeInitial(initial))
  const [portDraft, setPortDraft] = useState(() => String(makeInitial(initial).port))
  const [advanced, setAdvanced] = useState(false)
  const [testing, setTesting] = useState(false)
  const [password, setPassword] = useState('')
  const [jumpText, setJumpText] = useState('')

  useEffect(() => {
    setForm(makeInitial(initial))
    setPortDraft(String(makeInitial(initial).port))
    setAdvanced(false)
    setPassword('')
    setJumpText((initial?.jumpHosts ?? []).join(', '))
  }, [initial])

  const set = <K extends keyof Connection>(key: K, value: Connection[K]) =>
    setForm((current) => ({ ...current, [key]: value }))

  const authMode = connectionAuthMode(form.type)

  // Mirrors monitoring_enabled_for_profile (0x19ed450): only ssh profiles can
  // be monitored, and exec must be available.
  const monitoringSupported = monitoringEnabledForProfile({
    type: form.type === 'SSH/SFTP' ? 'ssh' : form.type.toLowerCase(),
    deviceMode: form.deviceMode,
    enableExecChannel: true,
    enableResourceMonitoring: true,
  })

  function changeType(type: Connection['type']) {
    setForm((current) => {
      const isStandard =
        current.port === 0 || current.port === 22 || current.port === 23 || current.port === 21
      const nextPort = isStandard
        ? type === 'Telnet'
          ? 23
          : type === 'FTP'
            ? 21
            : 22
        : current.port
      /* Follow the native per-type path while the field still holds the old
         type's default; a custom path is kept as typed. */
      const oldDefault = initialRemotePath(current.type, '')
      const nextPath =
        current.remotePath.trim() === '' || current.remotePath.trim() === oldDefault
          ? initialRemotePath(type, '')
          : current.remotePath
      return {
        ...current,
        type,
        port: nextPort,
        remotePath: nextPath,
        deviceMode: normalizeDeviceMode(type, current.deviceMode),
        /* Telnet logs in at its own prompt and FTP has no key auth; only an
           SSH profile keeps the key/password choice (#21). */
        auth: type === 'SSH/SFTP' ? current.auth : 'password',
      }
    })
    setPortDraft((current) => {
      const parsed = Number(current)
      const isStandard = current === '' || parsed === 0 || parsed === 22 || parsed === 23 || parsed === 21
      if (!isStandard) return current
      return String(type === 'Telnet' ? 23 : type === 'FTP' ? 21 : 22)
    })
  }

  const jumpEntries = parseJumpHosts(jumpText)
  const invalidJumpHosts = jumpEntries.filter((entry) => normalizeJumpHost(entry) === null)
  const jumpError = invalidJumpHosts.length
    ? `无法识别的跳板：${invalidJumpHosts.join('、')}`
    : jumpEntries.length > MAX_JUMP_HOSTS
      ? `最多 ${MAX_JUMP_HOSTS} 跳，当前 ${jumpEntries.length} 跳`
      : ''

  /* resolve_ssh_route refuses a proxy plus jump hosts on the same SSH profile. */
  const proxyJumpConflict = hasProxyJumpConflict({
    type: form.type,
    proxyId: form.proxyId,
    jumpHosts: jumpEntries,
  })

  function save() {
    if (jumpError) return
    if (proxyJumpConflict) {
      onToast(PROXY_JUMP_CONFLICT_MESSAGE)
      return
    }
    const name = form.name.trim() || form.host.trim() || '未命名连接'
    const host = form.host.trim() || 'example.com'
    /* Issue #27: 0 is stored as "use the protocol default" instead of being
       silently rewritten, so the field can hold the value the person typed. */
    const port = normalizeStoredPort(portDraft)
    const jumpHosts = jumpEntries
      .map((entry) => normalizeJumpHost(entry))
      .filter((entry): entry is string => entry !== null)
    onSave({
      ...form,
      name,
      host,
      port,
      jumpHosts,
      proxyId: form.proxyId || undefined,
      group: form.group.trim() || CONNECTION_DEFAULT_GROUP,
      remotePath: form.remotePath.trim(),
      deviceMode: normalizeDeviceMode(form.type, form.deviceMode),
      auth: authMode === 'ssh' ? form.auth : 'password',
    })
  }

  async function test() {
    if (!form.host.trim()) {
      onToast('请先填写主机地址')
      return
    }
    if (!canConnect()) {
      onToast('网页版需要先启动本地连接服务，再测试连接。')
      return
    }
    if (form.type === 'FTP') {
      onToast('FTP 使用用户名和密码连接，测试功能目前只支持 SSH 与 Telnet')
      return
    }
    if (form.type === 'Telnet') {
      if (!telnetSupported()) {
        onToast('当前本地服务版本不支持 Telnet，请更新本地服务后重试。')
        return
      }
      setTesting(true)
      const id = `test-${Date.now()}`
      const port = resolveConnectionPort('Telnet', portDraft)
      try {
        const info = await backend.telnetOpen(id, form.host.trim(), port, 120, 32)
        /* A TCP connect is not proof of a Telnet server (issue #28): an SSH
           daemon accepts the socket, prints its banner and hangs up. Read the
           greeting before reporting success. */
        const peek = await backend.readTelnet(id, 0, 0, 700).catch(() => null)
        const preview = peek ? [...peek.lines, peek.tail].filter(Boolean).join('\n').trim() : ''
        if (looksLikeSshService(preview)) {
          const banner = preview.split('\n').find((line) => looksLikeSshService(line)) || preview
          onToast(
            `该端口运行的是 SSH 服务（${banner.slice(0, 48)}），不是 Telnet。请改用 SSH/SFTP 连接，或填写 Telnet 端口。`,
          )
        } else {
          const firstLine = preview.split('\n').find(Boolean)
          onToast(
            `Telnet 服务可达 · ${info.latency_ms || 0}ms` +
              (firstLine ? ` · ${firstLine.slice(0, 40)}` : ''),
          )
        }
      } catch (error) {
        onToast(errorText(error))
      } finally {
        backend.closeTelnet(id).catch(() => undefined)
        setTesting(false)
      }
      return
    }
    if (form.auth === 'password' && !password) {
      onToast('请先输入测试用的密码')
      return
    }
    setTesting(true)
    try {
      const info = await backend.test({
        id: `test-${Date.now()}`,
        host: form.host.trim(),
        port: resolveConnectionPort(form.type, portDraft),
        username: form.username.trim(),
        auth:
          form.auth === 'password'
            ? { kind: 'password', password }
            : { kind: 'key', keyPath: form.keyPath || '~/.ssh/id_ed25519' },
      })
      onToast(`连接成功 · ${info.latency_ms}ms · ${info.fingerprint}`)
    } catch (error) {
      onToast(errorText(error))
    } finally {
      setTesting(false)
    }
  }

  const canSave = Boolean(form.host.trim()) && !jumpError

  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="conn-sheet" role="dialog" aria-label={initial ? '编辑连接' : '新建连接'}>
        <header className="settings-sheet-head">
          <span className="settings-sheet-icon">
            <Server size={17} />
          </span>
          <div>
            <div className="settings-sheet-title">{initial ? '编辑连接' : '新建连接'}</div>
            <div className="settings-sheet-sub">只填必要信息，其他设置默认隐藏</div>
          </div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="关闭连接设置">
            <X size={18} />
          </button>
        </header>

        <div className="conn-sheet-body">
          <div className="conn-preview">
            <span className={`status-dot ${form.status === 'online' ? 'online' : 'idle'}`} />
            <div className="conn-preview-main">
              <b>{form.name.trim() || '未命名连接'}</b>
              <span className="mono">
                {(form.username || 'user').trim()}@{form.host.trim() || 'host'}:
                {connectionPortLabel(form.type, portDraft)}
              </span>
            </div>
            <TypeBadge type={form.type} />
          </div>

          <section className="conn-section">
            <h3>基本信息</h3>
            <div className="conn-row">
              <label className="conn-field">
                <span>名称</span>
                <input
                  autoFocus
                  value={form.name}
                  placeholder="例如：生产 Web 服务器"
                  onChange={(e) => set('name', e.target.value)}
                />
              </label>
              <div className="conn-field">
                <span>分组 / 所属类型</span>
                <div className="conn-group-chips">
                  {groups.map((group) => (
                    <button
                      type="button"
                      key={group.id}
                      className={`conn-group-chip ${form.group === group.name ? 'on' : ''}`}
                      onClick={() => set('group', group.name)}
                    >
                      {group.name}
                      {form.group === group.name ? <Check size={11} /> : null}
                    </button>
                  ))}
                </div>
                <input
                  list="conn-group-options"
                  className="conn-group-input"
                  value={form.group}
                  placeholder="输入自定义分组，例如：测试环境、客户 A"
                  aria-label="自定义连接分组"
                  onChange={(e) => set('group', e.target.value)}
                />
                <datalist id="conn-group-options">
                  {groups.map((group) => (
                    <option value={group.name} key={group.id} />
                  ))}
                </datalist>
                <small className="conn-foot-hint">
                  分组可以自由输入，保存后会出现在连接筛选里；不再限制为「生产环境」。
                </small>
              </div>
            </div>

            <div className="conn-field" style={{ marginTop: 14 }}>
              <span>连接类型</span>
              <div className="conn-tiles three">
                {TYPE_OPTIONS.map(({ value, label, desc, icon: Icon }) => (
                  <button
                    type="button"
                    key={value}
                    className={`conn-tile ${form.type === value ? 'on' : ''}`}
                    aria-pressed={form.type === value}
                    onClick={() => changeType(value)}
                  >
                    <span className="conn-tile-icon"><Icon size={16} /></span>
                    <span className="conn-tile-copy">
                      <b>{label}</b>
                      <small>{desc}</small>
                    </span>
                    {form.type === value ? <Check size={13} className="conn-tile-check" /> : null}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="conn-section">
            <h3>服务器</h3>
            <div className="conn-row host-row">
              <label className="conn-field">
                <span>主机</span>
                <input
                  value={form.host}
                  placeholder="example.com / 192.168.1.10"
                  onChange={(e) => set('host', e.target.value)}
                />
              </label>
              <label className="conn-field port-field">
                <span>端口</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={portDraft}
                  aria-label="端口"
                  onChange={(e) => {
                    const next = e.target.value
                    if (!/^\d{0,5}$/.test(next)) return
                    setPortDraft(next)
                    set('port', next === '' ? 0 : Math.min(65535, Number(next)))
                  }}
                  onBlur={() => {
                    const stored = normalizeStoredPort(portDraft)
                    setPortDraft(stored === 0 ? '0' : String(stored))
                    set('port', stored)
                  }}
                />
              </label>
            </div>
            <small className="conn-foot-hint">
              端口 0 表示按协议自动选择：SSH/SFTP 22 · Telnet 23 · FTP 21。
            </small>
            <label className="conn-field" style={{ marginTop: 12 }}>
              <span>用户名</span>
              <input
                value={form.username}
                placeholder="deploy"
                onChange={(e) => set('username', e.target.value)}
              />
            </label>
            {form.type === 'Telnet' ? (
              <small className="conn-foot-hint">
                Telnet 登录名在终端提示符出现后输入；这里只用于预览和备注，不会预先发送。
              </small>
            ) : null}
          </section>

          {authMode === 'none' ? (
            <section className="conn-section">
              <h3>认证</h3>
              <div className="conn-note">
                Telnet 没有独立的认证配置。连接后终端会显示登录提示，直接输入用户名和密码即可。
              </div>
            </section>
          ) : (
            <section className="conn-section">
              <h3>认证</h3>
              <div className={`conn-tiles ${authMode === 'password' ? 'one' : 'two'}`}>
                {authMode === 'ssh' ? (
                  <button
                    type="button"
                    className={`conn-tile ${form.auth === 'key' ? 'on' : ''}`}
                    aria-pressed={form.auth === 'key'}
                    onClick={() => set('auth', 'key')}
                  >
                    <span className="conn-tile-icon"><KeyRound size={16} /></span>
                    <span className="conn-tile-copy">
                      <b>SSH 密钥</b>
                      <small>推荐，密钥只保存在本机</small>
                    </span>
                    {form.auth === 'key' ? <Check size={13} className="conn-tile-check" /> : null}
                  </button>
                ) : null}
                <button
                  type="button"
                  className={`conn-tile ${form.auth === 'password' || authMode === 'password' ? 'on' : ''}`}
                  aria-pressed={form.auth === 'password' || authMode === 'password'}
                  onClick={() => set('auth', 'password')}
                >
                  <span className="conn-tile-icon"><LockKeyhole size={16} /></span>
                  <span className="conn-tile-copy">
                    <b>密码</b>
                    <small>
                      {authMode === 'password'
                        ? 'FTP 密码只在连接时输入，不写入配置'
                        : '密码只在连接时输入，不写入配置'}
                    </small>
                  </span>
                  {form.auth === 'password' || authMode === 'password' ? (
                    <Check size={13} className="conn-tile-check" />
                  ) : null}
                </button>
              </div>

              {authMode === 'ssh' && form.auth === 'key' ? (
                <label className="conn-field" style={{ marginTop: 13 }}>
                  <span>私钥文件</span>
                  <input
                    className="mono"
                    value={form.keyPath ?? '~/.ssh/id_ed25519'}
                    placeholder="~/.ssh/id_ed25519"
                    onChange={(e) => set('keyPath', e.target.value)}
                  />
                </label>
              ) : (
                <label className="conn-field" style={{ marginTop: 13 }}>
                  <span>密码</span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    placeholder="仅用于本次测试连接"
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
              )}
            </section>
          )}

          <section className="conn-section conn-more">
            <button
              type="button"
              className={`conn-more-toggle ${advanced ? 'open' : ''}`}
              aria-expanded={advanced}
              onClick={() => setAdvanced((value) => !value)}
            >
              <span>更多设置</span>
              <small>{advanced ? '收起远程路径与备注' : '远程路径、备注'}</small>
              <ChevronDown size={14} />
            </button>
            {advanced ? (
              <div className="conn-advanced">
                <label className="conn-field" style={{ gridColumn: '1 / -1' }}>
                  <span>跳板机（ProxyJump）</span>
                  <input
                    value={jumpText}
                    placeholder="user@jump.example.com:22, user@jump2:2222"
                    onChange={(e) => setJumpText(e.target.value)}
                  />
                  <small
                    className="conn-foot-hint"
                    style={jumpError ? { color: 'var(--danger)' } : undefined}
                  >
                    {jumpError || `最多 ${MAX_JUMP_HOSTS} 跳 · 当前 ${jumpEntries.length} / ${MAX_JUMP_HOSTS}`}
                  </small>
                </label>
                <label className="conn-field" style={{ gridColumn: '1 / -1' }}>
                  <span>代理</span>
                  <select
                    value={form.proxyId ?? ''}
                    onChange={(e) => set('proxyId', e.target.value || undefined)}
                  >
                    <option value="">不使用代理</option>
                    {proxies.map((proxy) => (
                      <option key={proxy.id} value={proxy.id}>
                        {proxy.name} · {PROXY_KIND_LABELS[proxy.kind]} · {proxy.host}:{proxy.port}
                      </option>
                    ))}
                  </select>
                </label>
                {authMode === 'ssh' ? (
                  <label className="conn-field">
                    <span>设备模式</span>
                    <select
                      value={form.deviceMode ?? ''}
                      onChange={(e) =>
                        set(
                          'deviceMode',
                          (e.target.value || undefined) as Connection['deviceMode'],
                        )
                      }
                    >
                      <option value="">不指定</option>
                      {DEVICE_MODES.map((mode) => (
                        <option key={mode} value={mode}>
                          {DEVICE_MODE_LABELS[mode]} · {mode}
                        </option>
                      ))}
                    </select>
                    <small className="conn-foot-hint">
                      仅 SSH 保存；原版 0x1e53390 只接受 server / network-device
                    </small>
                  </label>
                ) : null}
                <label className="conn-field">
                  <span>远程路径</span>
                  <input
                    value={form.remotePath}
                    placeholder={initialRemotePath(form.type, '') || '留空'}
                    onChange={(e) => set('remotePath', e.target.value)}
                  />
                  <small className="conn-foot-hint">
                    留空按原生默认：SSH「.」/ FTP「/」/ Telnet 空（0x1e53200）
                  </small>
                </label>
                <label className="conn-field">
                  <span>备注</span>
                  <textarea
                    value={form.note}
                    placeholder="用途、负责人或注意事项"
                    onChange={(e) => set('note', e.target.value)}
                  />
                </label>
                <div className="conn-foot-hint" style={{ gridColumn: '1 / -1' }}>
                  自动重连：{RECONNECT_MODE_DEFAULT === 'none' ? '默认关闭（none）' : RECONNECT_MODE_DEFAULT}
                  <span style={{ color: 'var(--text-4)' }}> · 可在设置 → 连接默认中开启</span>
                </div>
                <div className="conn-foot-hint" style={{ gridColumn: '1 / -1' }}>
                  {monitoringSupported ? (
                    <>
                      资源监控：默认开启 · 每 {MONITORING_DEFAULT_INTERVAL_SECONDS}s ·{' '}
                      {MONITORING_DEFAULT_METRICS.length}/{MONITORING_METRIC_ORDER.length} 项
                      <span style={{ color: 'var(--text-4)' }}> · 关闭 exec 通道的配置不受监控</span>
                    </>
                  ) : (
                    <>
                      资源监控：此配置不启用（原生只对 ssh 类型生效，且
                      deviceMode=network-device 时不启用）
                    </>
                  )}
                </div>
              </div>
            ) : null}
          </section>
        </div>

        <footer className="conn-sheet-foot">
          <button type="button" className="btn btn-ghost tiny" onClick={test} disabled={testing}>
            {testing ? '测试中…' : '测试连接'}
          </button>
          <span className="conn-foot-hint">配置只保存在本机</span>
          <button type="button" className="btn btn-ghost tiny" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn btn-primary tiny" onClick={save} disabled={!canSave}>
            保存连接
          </button>
        </footer>
      </div>
    </div>
  )
}
