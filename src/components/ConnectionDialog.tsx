import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import {
  Activity,
  ChevronDown,
  FileText,
  KeyRound,
  Network,
  Server,
  Settings2,
  SquareTerminal,
  X,
} from 'lucide-react'
import type { Connection } from '../types'
import { Toggle } from './ui'

const NAV = [
  { id: 'ssh', label: 'SSH连接', icon: Server },
  { id: 'files', label: '文件区域', icon: FileText },
  { id: 'network', label: '网络与代理', icon: Network },
  { id: 'terminal', label: '终端', icon: SquareTerminal },
  { id: 'advanced', label: '高级设置', icon: Settings2 },
  { id: 'keepalive', label: '断线与保活', icon: Activity },
  { id: 'logs', label: '会话日志', icon: KeyRound },
]

export function ConnectionDialog({
  initial,
  groups,
  onSave,
  onClose,
  onToast,
}: {
  initial: Connection | null
  groups: { id: string; name: string }[]
  onSave: (c: Connection) => void
  onClose: () => void
  onToast: (text: string) => void
}) {
  const [tab, setTab] = useState('ssh')
  const [testing, setTesting] = useState(false)
  const [form, setForm] = useState<Connection>(() => makeInitial(initial))
  const [lowMode, setLowMode] = useState(false)
  const [followCwd, setFollowCwd] = useState(true)
  const [showHidden, setShowHidden] = useState(false)
  const [enableExec, setEnableExec] = useState(true)
  const [monitoring, setMonitoring] = useState(true)
  const [legacy, setLegacy] = useState(false)
  const [reconnect, setReconnect] = useState('backoff')
  const [logEnabled, setLogEnabled] = useState(true)
  const [logInput, setLogInput] = useState(false)
  const [logStamp, setLogStamp] = useState(true)
  const [logRaw, setLogRaw] = useState(false)
  const [paneMode, setPaneMode] = useState('auto')

  useEffect(() => {
    setForm(makeInitial(initial))
  }, [initial])

  const set = <K extends keyof Connection>(key: K, value: Connection[K]) =>
    setForm((f) => ({ ...f, [key]: value }))

  function save() {
    const name = form.name.trim() || '未命名连接'
    const host = form.host.trim() || 'example.com'
    onSave({ ...form, name, host })
  }

  function test() {
    setTesting(true)
    window.setTimeout(() => {
      setTesting(false)
      onToast(`连接测试成功 · ${Math.max(12, form.port % 40)}ms`)
    }, 700)
  }

  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dialog" role="dialog" aria-label={initial ? '编辑连接' : '新建连接'}>
        <div className="dialog-header">
          <div className="dialog-logo">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m8 9-3 3 3 3" />
              <path d="m16 9 3 3-3 3" />
            </svg>
          </div>
          <div>
            <div className="dialog-title">{initial ? '编辑连接' : '新建连接'}</div>
            <div className="dialog-title-sub">配置只保存在本机，密码不会写入日志</div>
          </div>
          <button type="button" className="dialog-close" aria-label="关闭" onClick={onClose}>
            <X size={19} />
          </button>
        </div>

        <div className="dialog-body">
          <nav className="dialog-nav">
            {NAV.map(({ id, label, icon: Icon }) => (
              <button
                type="button"
                key={id}
                className={tab === id ? 'active' : ''}
                onClick={() => setTab(id)}
              >
                <Icon size={18} strokeWidth={1.7} />
                {label}
              </button>
            ))}
          </nav>

          <div className="dialog-content">
            {tab === 'ssh' ? (
              <>
                <section className="form-section">
                  <h3 className="form-section-title">常规</h3>
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="conn-type">类型:</label>
                      <div style={{ position: 'relative' }}>
                        <select id="conn-type" value={form.type} onChange={(e) => set('type', e.target.value as Connection['type'])}>
                          <option>SSH/SFTP</option>
                          <option>Telnet</option>
                          <option>FTP</option>
                        </select>
                        <ChevronDown size={15} style={chevStyle} />
                      </div>
                    </div>
                    <div className="field">
                      <label htmlFor="conn-target">连接对象:</label>
                      <div style={{ position: 'relative' }}>
                        <select id="conn-target" defaultValue="server">
                          <option value="server">普通服务器</option>
                          <option value="device">网络设备（无 Shell）</option>
                        </select>
                        <ChevronDown size={15} style={chevStyle} />
                      </div>
                    </div>
                  </div>
                  <div className="form-note" style={{ marginTop: 14 }}>
                    网络设备通常没有 Linux/Windows Shell。选择网络设备后不会发送服务器探测命令，也不会打开 SFTP、目录跟随或资源监控；自动识别只使用 SSH 握手信息。
                  </div>

                  <div className="form-grid" style={{ marginTop: 18 }}>
                    <div className="field">
                      <label htmlFor="conn-group">分组:</label>
                      <div style={{ position: 'relative' }}>
                        <select id="conn-group" value={form.group} onChange={(e) => set('group', e.target.value)}>
                          {groups.map((g) => (
                            <option key={g.id} value={g.name}>
                              {g.name}
                            </option>
                          ))}
                        </select>
                        <ChevronDown size={15} style={chevStyle} />
                      </div>
                    </div>
                    <div className="field">
                      <label htmlFor="conn-name">名称:</label>
                      <input id="conn-name" value={form.name} placeholder="例如：生产 Web 服务器" onChange={(e) => set('name', e.target.value)} />
                    </div>
                  </div>

                  <div className="form-grid" style={{ marginTop: 15 }}>
                    <div className="field" style={{ gridColumn: 'span 1' }}>
                      <label htmlFor="conn-host">主机:</label>
                      <input id="conn-host" value={form.host} placeholder="example.com / 192.168.1.10 / 2001:db8::10" onChange={(e) => set('host', e.target.value)} />
                      <span className="hint">支持域名、IPv4、IPv6。不要填写协议、端口或路径。</span>
                    </div>
                    <div className="form-grid" style={{ gridTemplateColumns: '110px 1fr', gap: 12, alignContent: 'start' }}>
                      <div className="field">
                        <label htmlFor="conn-port">端口:</label>
                        <input id="conn-port" type="number" value={form.port} onChange={(e) => set('port', Number(e.target.value) || 22)} />
                      </div>
                      <div className="field">
                        <label htmlFor="conn-path">远程路径:</label>
                        <input id="conn-path" value={form.remotePath} onChange={(e) => set('remotePath', e.target.value)} />
                      </div>
                    </div>
                  </div>

                  <div className="switch-row" style={{ marginTop: 6 }}>
                    <Toggle on={lowMode} onChange={setLowMode} label="低占用 SSH 模式" />
                    <div>
                      <div className="switch-label">低占用 SSH 模式</div>
                      <div className="switch-desc">开启后仅保留终端连接，连接超时至少 60 秒。</div>
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor="conn-note">备注:</label>
                    <textarea id="conn-note" value={form.note} placeholder="用途、负责人或注意事项" onChange={(e) => set('note', e.target.value)} />
                  </div>
                </section>

                <section className="form-section">
                  <h3 className="form-section-title">认证</h3>
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="conn-auth">方法:</label>
                      <div style={{ position: 'relative' }}>
                        <select id="conn-auth" value={form.auth} onChange={(e) => set('auth', e.target.value as Connection['auth'])}>
                          <option value="key">SSH 密钥</option>
                          <option value="password">密码</option>
                        </select>
                        <ChevronDown size={15} style={chevStyle} />
                      </div>
                    </div>
                    <div className="field">
                      <label htmlFor="conn-user">用户名:</label>
                      <input id="conn-user" value={form.username} placeholder="deploy" onChange={(e) => set('username', e.target.value)} />
                    </div>
                  </div>

                  {form.auth === 'key' ? (
                    <div className="field" style={{ marginTop: 15 }}>
                      <label htmlFor="conn-key">私钥:</label>
                      <div style={{ position: 'relative' }}>
                        <select id="conn-key" value={form.keyName ?? 'deploy_ed25519'} onChange={(e) => set('keyName', e.target.value)}>
                          <option>deploy_ed25519</option>
                          <option>ops_ed25519</option>
                          <option>admin_ed25519</option>
                          <option>backup_ed25519</option>
                        </select>
                        <ChevronDown size={15} style={chevStyle} />
                      </div>
                      <span className="hint">私钥只保存在本机密钥库。推荐使用 ED25519，并通过密码短语保护。</span>
                    </div>
                  ) : (
                    <div className="field" style={{ marginTop: 15 }}>
                      <label htmlFor="conn-pass">密码:</label>
                      <input id="conn-pass" type="password" placeholder="••••••••" autoComplete="new-password" />
                      <span className="hint">网页演示版不会保存密码；桌面版保存在系统凭据库。</span>
                    </div>
                  )}

                  <div className="form-grid" style={{ marginTop: 15 }}>
                    <div className="field">
                      <label htmlFor="conn-sudo">sudo 密码（可选填）:</label>
                      <input id="conn-sudo" type="password" placeholder="用于提权命令" autoComplete="new-password" />
                    </div>
                    <div className="field">
                      <label htmlFor="conn-su">su 密码（可选填）:</label>
                      <input id="conn-su" type="password" placeholder="用于 root 文件视图" autoComplete="new-password" />
                    </div>
                  </div>
                </section>
              </>
            ) : null}

            {tab === 'files' ? (
              <>
                <section className="form-section">
                  <h3 className="form-section-title">文件区域</h3>
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="file-mode">文件面板模式:</label>
                      <div style={{ position: 'relative' }}>
                        <select id="file-mode" value={paneMode} onChange={(e) => setPaneMode(e.target.value)}>
                          <option value="auto">跟随会话（自动）</option>
                          <option value="dual">始终双栏</option>
                          <option value="local">本地优先</option>
                          <option value="remote">远端优先</option>
                        </select>
                        <ChevronDown size={15} style={chevStyle} />
                      </div>
                    </div>
                    <div className="field">
                      <label htmlFor="file-start">起始目录:</label>
                      <input id="file-start" value={form.remotePath} onChange={(e) => set('remotePath', e.target.value)} />
                    </div>
                  </div>
                  <div className="switch-row">
                    <Toggle on={followCwd} onChange={setFollowCwd} label="跟随终端目录" />
                    <div>
                      <div className="switch-label">跟随终端当前目录</div>
                      <div className="switch-desc">在终端执行 cd 后，文件面板自动切换到对应目录。</div>
                    </div>
                  </div>
                  <div className="switch-row">
                    <Toggle on={showHidden} onChange={setShowHidden} label="显示隐藏文件" />
                    <div>
                      <div className="switch-label">显示隐藏文件</div>
                      <div className="switch-desc">显示以 . 开头的文件与目录。</div>
                    </div>
                  </div>
                </section>
              </>
            ) : null}

            {tab === 'network' ? (
              <>
                <section className="form-section">
                  <h3 className="form-section-title">代理与转发</h3>
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="proxy">代理:</label>
                      <div style={{ position: 'relative' }}>
                        <select id="proxy" defaultValue="none">
                          <option value="none">不使用代理</option>
                          <option value="office">办公网 SOCKS5</option>
                          <option value="staging">预发布 HTTP 代理</option>
                        </select>
                        <ChevronDown size={15} style={chevStyle} />
                      </div>
                    </div>
                    <div className="field">
                      <label htmlFor="jump">跳板机:</label>
                      <div style={{ position: 'relative' }}>
                        <select id="jump" defaultValue="none">
                          <option value="none">不使用跳板机</option>
                          <option value="bastion">跳板机 · 203.0.113.7:2222</option>
                        </select>
                        <ChevronDown size={15} style={chevStyle} />
                      </div>
                    </div>
                  </div>
                  <div className="form-grid" style={{ marginTop: 15 }}>
                    <div className="field">
                      <label htmlFor="timeout">连接超时（秒）:</label>
                      <input id="timeout" type="number" defaultValue={15} />
                    </div>
                    <div className="field">
                      <label htmlFor="ka">保活间隔（秒）:</label>
                      <input id="ka" type="number" defaultValue={30} />
                    </div>
                  </div>
                  <div className="form-note" style={{ marginTop: 16 }}>
                    代理与跳板机凭据单独加密保存。网页演示版仅展示配置界面，不会建立真实网络连接。
                  </div>
                </section>
              </>
            ) : null}

            {tab === 'terminal' ? (
              <>
                <section className="form-section">
                  <h3 className="form-section-title">终端</h3>
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="term-type">终端类型:</label>
                      <div style={{ position: 'relative' }}>
                        <select id="term-type" defaultValue="xterm-256color">
                          <option>xterm-256color</option>
                          <option>xterm</option>
                          <option>vt220</option>
                        </select>
                        <ChevronDown size={15} style={chevStyle} />
                      </div>
                    </div>
                    <div className="field">
                      <label htmlFor="encoding">编码:</label>
                      <div style={{ position: 'relative' }}>
                        <select id="encoding" defaultValue="utf-8">
                          <option>UTF-8</option>
                          <option>GB18030</option>
                          <option>GBK</option>
                          <option>EUC-JP</option>
                          <option>Shift_JIS</option>
                        </select>
                        <ChevronDown size={15} style={chevStyle} />
                      </div>
                    </div>
                  </div>
                  <div className="form-grid" style={{ marginTop: 15 }}>
                    <div className="field">
                      <label htmlFor="fontsize">字体大小:</label>
                      <input id="fontsize" type="number" defaultValue={13} />
                    </div>
                    <div className="field">
                      <label htmlFor="scrollback">滚动缓冲（行）:</label>
                      <input id="scrollback" type="number" defaultValue={10000} />
                    </div>
                  </div>
                </section>
              </>
            ) : null}

            {tab === 'advanced' ? (
              <>
                <section className="form-section">
                  <h3 className="form-section-title">高级设置</h3>
                  <div className="switch-row">
                    <Toggle on={enableExec} onChange={setEnableExec} label="启用远程命令通道" />
                    <div>
                      <div className="switch-label">启用独立 Exec 通道</div>
                      <div className="switch-desc">用于后台命令、目录探测与资源监控，不打断可见终端。</div>
                    </div>
                  </div>
                  <div className="switch-row">
                    <Toggle on={monitoring} onChange={setMonitoring} label="启用资源监控" />
                    <div>
                      <div className="switch-label">启用资源监控</div>
                      <div className="switch-desc">每秒采集 CPU、内存、磁盘、网络与进程指标。</div>
                    </div>
                  </div>
                  <div className="switch-row">
                    <Toggle on={legacy} onChange={setLegacy} label="兼容旧算法" />
                    <div>
                      <div className="switch-label">允许旧版 SSH 算法</div>
                      <div className="switch-desc">仅在连接老旧网络设备时开启，会降低安全性。</div>
                    </div>
                  </div>
                </section>
              </>
            ) : null}

            {tab === 'keepalive' ? (
              <>
                <section className="form-section">
                  <h3 className="form-section-title">断线与保活</h3>
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="reconnect">自动重连:</label>
                      <div style={{ position: 'relative' }}>
                        <select id="reconnect" value={reconnect} onChange={(e) => setReconnect(e.target.value)}>
                          <option value="backoff">指数退避（推荐）</option>
                          <option value="always">始终重连</option>
                          <option value="none">不自动重连</option>
                        </select>
                        <ChevronDown size={15} style={chevStyle} />
                      </div>
                    </div>
                    <div className="field">
                      <label htmlFor="retry">重连间隔（秒）:</label>
                      <input id="retry" type="number" defaultValue={5} />
                    </div>
                  </div>
                  <div className="form-grid" style={{ marginTop: 15 }}>
                    <div className="field">
                      <label htmlFor="retrymax">最大尝试次数:</label>
                      <input id="retrymax" type="number" defaultValue={8} />
                    </div>
                    <div className="field">
                      <label htmlFor="misses">保活最大丢失次数:</label>
                      <input id="misses" type="number" defaultValue={3} />
                    </div>
                  </div>
                  <div className="form-note" style={{ marginTop: 16 }}>
                    长时间运行的日志跟随建议开启保活。网络切换后会自动使用原凭据重连，并保留滚动缓冲。
                  </div>
                </section>
              </>
            ) : null}

            {tab === 'logs' ? (
              <>
                <section className="form-section">
                  <h3 className="form-section-title">会话日志</h3>
                  <div className="switch-row">
                    <Toggle on={logEnabled} onChange={setLogEnabled} label="启用会话日志" />
                    <div>
                      <div className="switch-label">保存会话输出到本地日志</div>
                      <div className="switch-desc">默认只记录终端输出，不记录键盘输入，避免密码泄露。</div>
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="logdir">日志目录:</label>
                    <input id="logdir" defaultValue="~/.local/share/debuginssh/logs" />
                  </div>
                  <div className="switch-row">
                    <Toggle on={logInput} onChange={setLogInput} label="记录键盘输入" />
                    <div>
                      <div className="switch-label">同时记录键盘输入</div>
                      <div className="switch-desc">包含敏感信息的风险较高，仅在明确需要时开启。</div>
                    </div>
                  </div>
                  <div className="switch-row">
                    <Toggle on={logStamp} onChange={setLogStamp} label="添加时间戳" />
                    <div>
                      <div className="switch-label">为每行添加时间戳</div>
                      <div className="switch-desc">便于与远端服务日志对齐排查。</div>
                    </div>
                  </div>
                  <div className="switch-row">
                    <Toggle on={logRaw} onChange={setLogRaw} label="原始模式" />
                    <div>
                      <div className="switch-label">保留 ANSI 转义序列</div>
                      <div className="switch-desc">关闭后写入日志时会自动清理颜色控制字符。</div>
                    </div>
                  </div>
                </section>
              </>
            ) : null}
          </div>
        </div>

        <div className="dialog-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn btn-ghost" onClick={test} disabled={testing}>
            {testing ? '测试中…' : '测试'}
          </button>
          <button type="button" className="btn btn-primary" style={{ minWidth: 96 }} onClick={save}>
            保存
          </button>
        </div>
      </div>
    </div>
  )
}

const chevStyle: CSSProperties = {
  position: 'absolute',
  right: 12,
  top: '50%',
  transform: 'translateY(-50%)',
  pointerEvents: 'none',
  color: 'var(--text-3)',
}

function makeInitial(initial: Connection | null): Connection {
  return (
    initial ?? {
      id: `c-${Date.now()}`,
      name: '',
      host: '',
      port: 22,
      username: 'root',
      type: 'SSH/SFTP',
      group: '生产环境',
      note: '',
      remotePath: '.',
      auth: 'key',
      keyName: 'deploy_ed25519',
      status: 'offline',
      color: '#8bbfff',
    }
  )
}
