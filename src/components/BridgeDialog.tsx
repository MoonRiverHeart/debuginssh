import { useEffect, useState } from 'react'
import {
  Check,
  Copy,
  ExternalLink,
  MonitorDown,
  PlugZap,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  WifiOff,
  X,
} from 'lucide-react'

export type BridgeState = 'checking' | 'online' | 'offline'

export function BridgeDialog({
  state,
  address,
  onClose,
  onRetry,
  onToast,
}: {
  state: BridgeState
  address: string
  onClose: () => void
  onRetry: (address?: string) => Promise<boolean>
  onToast: (text: string) => void
}) {
  const [draft, setDraft] = useState(address)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setDraft(address)
  }, [address])

  const command = 'npm run app'

  async function copyCommand() {
    try {
      await navigator.clipboard?.writeText(command)
      setCopied(true)
      onToast('启动命令已复制')
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      onToast('浏览器不允许自动复制，请手动选中命令')
    }
  }

  async function retry() {
    setBusy(true)
    const ok = await onRetry(draft.trim() || undefined)
    setBusy(false)
    onToast(ok ? '本地连接服务已就绪' : '还没有检测到本地服务，请确认它正在运行')
  }

  function openLocalPage() {
    const target = (draft.trim() || address).replace(/\/+$/, '') || 'http://127.0.0.1:17822'
    window.open(`${target}/`, '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="conn-sheet bridge-sheet" role="dialog" aria-label="本地连接服务">
        <header className="settings-sheet-head">
          <span className={`settings-sheet-icon ${state === 'online' ? 'ok' : ''}`}>
            <PlugZap size={17} />
          </span>
          <div>
            <div className="settings-sheet-title">本地连接服务</div>
            <div className="settings-sheet-sub">
              {state === 'online'
                ? '网页版已可以登录真实服务器'
                : state === 'checking'
                  ? '正在检测本机服务…'
                  : '网页版连接真实服务器需要它'}
            </div>
          </div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </header>

        <div className="conn-sheet-body bridge-body">
          <div className={`bridge-hero ${state}`}>
            <span className="bridge-hero-icon">
              {state === 'online' ? <ShieldCheck size={22} /> : state === 'checking' ? <RefreshCw size={22} className="spin" /> : <WifiOff size={22} />}
            </span>
            <div>
              <b>
                {state === 'online'
                  ? '本地服务已连接'
                  : state === 'checking'
                    ? '正在检测 127.0.0.1…'
                    : '本地服务还没有启动'}
              </b>
              <p>
                {state === 'online'
                  ? '现在新建连接会真的登录服务器：命令在远端执行，文件通过 SFTP 传输。凭据只留在内存里。'
                  : '浏览器出于安全不能直接打开 SSH。启动下面这个小程序后，它会安静地在后台运行，这个网页就能真实连接、执行命令和传文件。'}
              </p>
            </div>
            {state === 'online' ? <Check size={18} className="bridge-hero-check" /> : null}
          </div>

          {state !== 'online' ? (
            <>
              <section className="bridge-step">
                <span className="bridge-step-no">1</span>
                <div className="bridge-step-main">
                  <div className="bridge-step-title">在项目文件夹里运行一次</div>
                  <div className="bridge-command">
                    <Terminal size={14} />
                    <code>{command}</code>
                    <button type="button" className="mini-btn" onClick={() => void copyCommand()} aria-label="复制启动命令" title="复制命令">
                      {copied ? <Check size={13} /> : <Copy size={13} />}
                    </button>
                  </div>
                  <div className="bridge-step-note">
                    它会构建网页、启动本地服务并自动打开网页。启动后没有窗口，关掉命令行窗口即停止。
                  </div>
                </div>
              </section>

              <section className="bridge-step">
                <span className="bridge-step-no">2</span>
                <div className="bridge-step-main">
                  <div className="bridge-step-title">回到这个页面，或打开本地地址</div>
                  <div className="bridge-address-row">
                    <label className="bridge-address">
                      <Server size={14} />
                      <input
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        aria-label="本地服务地址"
                        spellCheck={false}
                        placeholder="http://127.0.0.1:17822"
                      />
                    </label>
                    <button type="button" className="btn btn-light tiny" onClick={openLocalPage}>
                      <ExternalLink size={13} />
                      打开本地页面
                    </button>
                  </div>
                  <div className="bridge-step-note">
                    服务只监听本机 127.0.0.1，同一局域网的其他人无法访问。页面每几秒会自动检测一次。
                  </div>
                </div>
              </section>

              <div className="bridge-alt">
                <MonitorDown size={15} />
                <div>
                  <b>已经安装了桌面版？</b>
                  <span>直接打开 DebugInSSH 桌面版，SSH、SFTP、命令历史和日志过滤都在里面，不需要这个服务。</span>
                </div>
              </div>
            </>
          ) : (
            <div className="bridge-online-meta">
              <div>
                <span>服务地址</span>
                <b className="mono">{draft || address}</b>
              </div>
              <div>
                <span>能力</span>
                <b>SSH 终端 · SFTP 文件传输 · 本机 Shell</b>
              </div>
              <div>
                <span>安全</span>
                <b>只监听本机 · 凭据不写入磁盘</b>
              </div>
            </div>
          )}
        </div>

        <footer className="conn-sheet-foot bridge-foot">
          <span className={`bridge-status ${state}`}>
            <span className="bridge-status-dot" />
            {state === 'online' ? '已就绪' : state === 'checking' ? '检测中' : '未检测到服务'}
          </span>
          <button type="button" className="btn btn-ghost tiny" onClick={() => void retry()} disabled={busy}>
            <RefreshCw size={13} className={busy ? 'spin' : undefined} />
            重新检测
          </button>
          <button type="button" className="btn btn-primary tiny" onClick={onClose}>
            {state === 'online' ? '开始连接' : '知道了'}
          </button>
        </footer>
      </div>
    </div>
  )
}
