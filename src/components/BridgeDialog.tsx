import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  Monitor,
  MonitorDown,
  Play,
  PlugZap,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Terminal,
  WifiOff,
  X,
} from 'lucide-react'

export type BridgeState = 'checking' | 'online' | 'offline'

const RELEASES = 'https://github.com/MoonRiverHeart/debuginssh/releases'
// The packages ship with the static web build, so the first-run download works
// right away. When this page is itself served by the native companion, the
// companion has no copy of the packages and uses the GitHub release instead.
const SERVED_BY_HELPER =
  typeof window !== 'undefined' && window.location.port === '17822'
const WINDOWS_ZIP = SERVED_BY_HELPER
  ? `${RELEASES}/latest/download/DebugInSSH-local-service-windows-x86_64.zip`
  : './download/DebugInSSH-local-service-windows-x86_64.zip'
const LINUX_TAR = SERVED_BY_HELPER
  ? `${RELEASES}/latest/download/DebugInSSH-local-service-linux-x86_64.tar.gz`
  : './download/DebugInSSH-local-service-linux-x86_64.tar.gz'

type Platform = 'windows' | 'linux' | 'other'

function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'other'
  const ua = navigator.userAgent
  if (/Windows/i.test(ua)) return 'windows'
  if (/Linux|X11/i.test(ua)) return 'linux'
  return 'other'
}

export function BridgeDialog({
  state,
  address,
  native,
  onClose,
  onRetry,
  onToast,
}: {
  state: BridgeState
  address: string
  native?: boolean
  onClose: () => void
  onRetry: (address?: string) => Promise<boolean>
  onToast: (text: string) => void
}) {
  const [draft, setDraft] = useState(address)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [launching, setLaunching] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [showDownload, setShowDownload] = useState(state !== 'online')
  const [installed, setInstalled] = useState(() => {
    try {
      return localStorage.getItem('bridgeInstalled') === '1'
    } catch {
      return false
    }
  })
  const platform = useMemo(detectPlatform, [])
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    setDraft(address)
  }, [address])

  useEffect(() => {
    setShowDownload(state !== 'online')
    if (state === 'online') {
      setLaunching(false)
      setInstalled(true)
      try {
        localStorage.setItem('bridgeInstalled', '1')
      } catch {
        /* storage can be unavailable */
      }
    }
  }, [state, native])

  useEffect(() => {
    if (!launching) return
    const started = Date.now()
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 500)
    return () => window.clearInterval(timer)
  }, [launching])

  async function copyCommand() {
    try {
      await navigator.clipboard?.writeText('npm run app')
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

  /**
   * The browser is not allowed to start a local program by itself. After the
   * one-time helper is installed it registers the `debuginssh://` protocol, so
   * this button really does start the service with a single click. Until then
   * the download panel below is the one-time install path.
   */
  async function oneClick() {
    if (launching) return
    if (!installed) {
      // First run: the browser cannot start a program by itself, so hand over
      // the one-time installer and explain the single double-click.
      setShowDownload(true)
      const target = platform === 'windows' ? WINDOWS_ZIP : platform === 'linux' ? LINUX_TAR : ''
      if (target) {
        onToast('下载完成后双击一次，本地服务就会装好')
        window.location.href = target
      } else {
        onToast('请选择下面的系统下载，双击一次即可')
      }
      return
    }
    setLaunching(true)
    setElapsed(0)
    setShowDownload(false)
    try {
      window.location.href = 'debuginssh://start'
    } catch {
      /* no protocol handler yet: the download panel appears below */
    }
    const started = Date.now()
    while (alive.current && Date.now() - started < 18_000) {
      await new Promise((resolve) => window.setTimeout(resolve, 1100))
      if (!alive.current) return
      const ok = await onRetry()
      if (ok) {
        onToast('本地服务已启动，网页版可以真实连接了')
        window.setTimeout(onClose, 750)
        return
      }
      if (Date.now() - started > 3200) setShowDownload(true)
    }
    if (alive.current) {
      setLaunching(false)
      setShowDownload(true)
      onToast('还没有检测到本地服务，请先下载一次（只需一次）')
    }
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
                  : '一键启动，之后随电脑自动运行'}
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
                    : '浏览器不能直接打开 SSH'}
              </b>
              <p>
                {state === 'online'
                  ? '现在新建连接会真的登录服务器：命令在远端执行，文件通过 SFTP 传输。凭据只留在内存里。'
                  : '所以需要一个小程序在本机替网页完成 SSH。它只监听 127.0.0.1，不会把你的密码发送到任何地方。'}
              </p>
            </div>
            {state === 'online' ? <Check size={18} className="bridge-hero-check" /> : null}
          </div>

          {state !== 'online' ? (
            <>
              <button
                type="button"
                className={`bridge-launch ${launching ? 'waiting' : ''}`}
                onClick={() => void oneClick()}
                disabled={launching}
              >
                <span className="bridge-launch-icon">
                  {launching ? <RefreshCw size={20} className="spin" /> : <Play size={20} />}
                </span>
                <span className="bridge-launch-copy">
                  <b>
                    {launching
                      ? '正在启动本地服务…'
                      : installed
                        ? '一键启动本地服务'
                        : '下载本地服务（首次安装）'}
                  </b>
                  <small>
                    {launching
                      ? `已等待 ${elapsed} 秒，正在检测 127.0.0.1…`
                      : installed
                        ? '装过一次之后，以后点这里就行：不用终端，也不用输入命令'
                        : '浏览器不能自己启动程序：下载后双击一次，以后就能一键启动'}
                  </small>
                </span>
                {launching ? <span className="bridge-launch-dots"><i /><i /><i /></span> : <ArrowRight size={18} />}
              </button>

              <div className={`bridge-downloads ${showDownload ? '' : 'muted'}`}>
                <div className="bridge-downloads-head">
                  <span className="bridge-downloads-badge"><Download size={14} /></span>
                  <div>
                    <b>第一次使用？下载一次本地服务</b>
                    <small>解压后双击一次。它会装进用户目录、开机自动启动，并打开这个网页。</small>
                  </div>
                </div>
                <div className="bridge-download-grid">
                  <a className={`bridge-download ${platform === 'windows' ? 'recommended' : ''}`} href={WINDOWS_ZIP} target="_blank" rel="noreferrer">
                    <span className="bridge-download-icon"><Monitor size={19} /></span>
                    <span className="bridge-download-copy">
                      <b>Windows <em>64 位</em></b>
                      <small>解压后双击 DebugInSSH-Local-Service.exe</small>
                    </span>
                    {platform === 'windows' ? <span className="bridge-download-tag">推荐</span> : <Download size={15} />}
                  </a>
                  <a className={`bridge-download ${platform === 'linux' ? 'recommended' : ''}`} href={LINUX_TAR} target="_blank" rel="noreferrer">
                    <span className="bridge-download-icon"><Terminal size={19} /></span>
                    <span className="bridge-download-copy">
                      <b>Linux <em>x86_64</em></b>
                      <small>解压后运行 启动本地服务.sh</small>
                    </span>
                    {platform === 'linux' ? <span className="bridge-download-tag">推荐</span> : <Download size={15} />}
                  </a>
                </div>
                <div className="bridge-download-note">
                  <Sparkles size={13} />
                  <span>不需要找安装路径，也不需要打开终端。安装完成后，这个网页会在几秒内自动连上。</span>
                </div>
                <button
                  type="button"
                  className="bridge-installed-link"
                  onClick={() => {
                    setInstalled(true)
                    try {
                      localStorage.setItem('bridgeInstalled', '1')
                    } catch {
                      /* ignore */
                    }
                    window.location.href = 'debuginssh://start'
                  }}
                >
                  已经装好了？直接启动本地服务
                  <ArrowRight size={13} />
                </button>
              </div>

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
                <button type="button" className="btn btn-light tiny" onClick={() => void retry()} disabled={busy}>
                  <RefreshCw size={13} className={busy ? 'spin' : undefined} />
                  重新检测
                </button>
                <button type="button" className="btn btn-ghost tiny" onClick={openLocalPage}>
                  <ExternalLink size={13} />
                  本地页面
                </button>
              </div>

              <div className="bridge-alt">
                <MonitorDown size={15} />
                <div>
                  <b>不想装本地服务？直接用桌面版</b>
                  <span>
                    桌面版内置 SSH 和 SFTP，双击图标就能用，不需要网页和这个服务。
                    {' '}
                    <a href={RELEASES} target="_blank" rel="noreferrer">前往下载 →</a>
                  </span>
                </div>
              </div>

              <details className="bridge-advanced">
                <summary>开发者：从项目目录启动</summary>
                <div className="bridge-command">
                  <Terminal size={14} />
                  <code>npm run app</code>
                  <button type="button" className="mini-btn" onClick={() => void copyCommand()} aria-label="复制启动命令" title="复制命令">
                    {copied ? <Check size={13} /> : <Copy size={13} />}
                  </button>
                </div>
                <p>需要 Node.js 18+ 和项目源码；普通使用不需要这一步。</p>
              </details>
            </>
          ) : (
            <>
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
              <div className="bridge-alt bridge-auto">
                <ShieldCheck size={15} />
                <div>
                  <b>{native ? '已经设置为随电脑启动' : '本地服务运行中'}</b>
                  <span>
                    {native
                      ? '下次打开网页会自动连上，不需要再运行任何命令。服务地址也可以手动修改后重新检测。'
                      : '这是从项目目录启动的本地服务。安装一键服务后，它会随电脑自动启动。'}
                  </span>
                </div>
              </div>
            </>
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
