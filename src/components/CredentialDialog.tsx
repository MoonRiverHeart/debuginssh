import { useEffect, useState } from 'react'
import { Check, KeyRound, LockKeyhole, Server, ShieldCheck, X } from 'lucide-react'
import type { AuthInput } from '../api'
import type { Connection } from '../types'
import { connectionPortLabel } from '../features'

type Mode = 'key' | 'password' | 'agent'

export function CredentialDialog({
  connection,
  saved = false,
  onCancel,
  onSubmit,
}: {
  connection: Connection
  saved?: boolean
  onCancel: () => void
  onSubmit: (auth: AuthInput, keyPath: string | undefined, remember: boolean) => void
}) {
  const [mode, setMode] = useState<Mode>(connection.auth === 'password' ? 'password' : 'key')
  const [keyPath, setKeyPath] = useState(connection.keyPath || '~/.ssh/id_ed25519')
  const [passphrase, setPassphrase] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)

  useEffect(() => {
    setMode(connection.auth === 'password' ? 'password' : 'key')
    setKeyPath(connection.keyPath || '~/.ssh/id_ed25519')
    setPassphrase('')
    setPassword('')
    setRemember(false)
  }, [connection])

  const canSubmit = mode === 'password' ? password.length > 0 : mode === 'key' ? keyPath.trim().length > 0 : true

  function submit() {
    if (!canSubmit) return
    if (mode === 'password') {
      onSubmit({ kind: 'password', password }, keyPath.trim() || undefined, remember)
    } else if (mode === 'key') {
      onSubmit(
        { kind: 'key', keyPath: keyPath.trim(), passphrase: passphrase || undefined },
        keyPath.trim(),
        false,
      )
    } else {
      onSubmit({ kind: 'agent' }, keyPath.trim() || undefined, false)
    }
  }

  return (
    <div className="overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel() }}>
      <div className="conn-sheet" role="dialog" aria-label={`连接到 ${connection.name}`}>
        <header className="settings-sheet-head">
          <span className="settings-sheet-icon">
            <ShieldCheck size={17} />
          </span>
          <div>
            <div className="settings-sheet-title">连接到 {connection.name}</div>
            <div className="settings-sheet-sub mono">
              {connection.username}@{connection.host}:{connectionPortLabel(connection.type, connection.port)} · {connection.type}
            </div>
          </div>
          <button type="button" className="dialog-close" onClick={onCancel} aria-label="取消连接">
            <X size={18} />
          </button>
        </header>

        <div className="conn-sheet-body">
          <section className="conn-section">
            <h3>认证方式</h3>
            <div className="conn-tiles three">
              <button
                type="button"
                className={`conn-tile ${mode === 'key' ? 'on' : ''}`}
                aria-pressed={mode === 'key'}
                onClick={() => setMode('key')}
              >
                <span className="conn-tile-icon"><KeyRound size={16} /></span>
                <span className="conn-tile-copy">
                  <b>SSH 密钥</b>
                  <small>使用本机私钥</small>
                </span>
                {mode === 'key' ? <Check size={13} className="conn-tile-check" /> : null}
              </button>
              <button
                type="button"
                className={`conn-tile ${mode === 'password' ? 'on' : ''}`}
                aria-pressed={mode === 'password'}
                onClick={() => setMode('password')}
              >
                <span className="conn-tile-icon"><LockKeyhole size={16} /></span>
                <span className="conn-tile-copy">
                  <b>密码</b>
                  <small>只用于本次连接</small>
                </span>
                {mode === 'password' ? <Check size={13} className="conn-tile-check" /> : null}
              </button>
              <button
                type="button"
                className={`conn-tile ${mode === 'agent' ? 'on' : ''}`}
                aria-pressed={mode === 'agent'}
                onClick={() => setMode('agent')}
              >
                <span className="conn-tile-icon"><Server size={16} /></span>
                <span className="conn-tile-copy">
                  <b>SSH Agent</b>
                  <small>使用已加载的密钥</small>
                </span>
                {mode === 'agent' ? <Check size={13} className="conn-tile-check" /> : null}
              </button>
            </div>

            {mode === 'key' ? (
              <>
                <label className="conn-field" style={{ marginTop: 14 }}>
                  <span>私钥文件</span>
                  <input
                    autoFocus
                    className="mono"
                    value={keyPath}
                    placeholder="~/.ssh/id_ed25519"
                    onChange={(event) => setKeyPath(event.target.value)}
                  />
                </label>
                <label className="conn-field" style={{ marginTop: 12 }}>
                  <span>私钥口令（没有可留空）</span>
                  <input
                    type="password"
                    autoComplete="off"
                    value={passphrase}
                    placeholder="••••••••"
                    onChange={(event) => setPassphrase(event.target.value)}
                  />
                </label>
              </>
            ) : null}

            {mode === 'password' ? (
              <>
                <label className="conn-field" style={{ marginTop: 14 }}>
                  <span>密码</span>
                  <input
                    autoFocus
                    type="password"
                    autoComplete="off"
                    value={password}
                    placeholder="输入服务器密码"
                    onChange={(event) => setPassword(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter') submit() }}
                  />
                </label>
                <label className="conn-check">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(event) => setRemember(event.target.checked)}
                  />
                  <span>
                    <b>记住密码，下次直接连接</b>
                    <small>
                      使用本机随机密钥加密后保存在这个浏览器里；能防误看，但不能防本机上
                      有权限的程序。私人设备再勾选。
                    </small>
                  </span>
                </label>
                {saved ? (
                  <div className="conn-foot-hint" style={{ marginTop: 8 }}>
                    这台设备已经保存了此连接的密码，连接时会自动使用；可在设置 → 安全里清除。
                  </div>
                ) : null}
              </>
            ) : null}

            {mode === 'agent' ? (
              <div className="conn-foot-hint" style={{ marginTop: 14 }}>
                将使用当前系统 SSH Agent 中已加载的密钥，请确认 ssh-agent 正在运行。
              </div>
            ) : null}

            <div className="conn-foot-hint" style={{ marginTop: 14 }}>
              凭据只在连接时使用；只有勾选“记住密码”才会保存密码。
            </div>
          </section>
        </div>

        <footer className="conn-sheet-foot">
          <span className="conn-foot-hint">主机密钥首次连接时会记录指纹</span>
          <button type="button" className="btn btn-ghost tiny" onClick={onCancel}>
            取消
          </button>
          <button type="button" className="btn btn-primary tiny" onClick={submit} disabled={!canSubmit}>
            连接
          </button>
        </footer>
      </div>
    </div>
  )
}
