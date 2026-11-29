import { useEffect, useState } from 'react'
import {
  Check,
  ChevronDown,
  Moon,
  Pencil,
  Settings2,
  Sun,
  Terminal,
  Trash2,
  X,
} from 'lucide-react'
import {
  clampTerminalFont,
  COMMAND_HISTORY_LIMIT,
  COMMAND_HISTORY_UI_LIMIT,
  KEEPALIVE_INTERVAL_DEFAULT,
  KEEPALIVE_MAX_MISSES_DEFAULT,
  resolveKeepalive,
  TERMINAL_FONT_MAX,
  TERMINAL_FONT_MIN,
} from '../mechanics'
import { loadState, saveState } from '../storage'

const FONT_PRESETS = [12, 13, 14, 15, 16]
const INTERVAL_PRESETS = [15, 30, 60, 120]
const MISS_PRESETS = [2, 3, 5, 8]

function InlineEdit({
  label,
  value,
  onSave,
  placeholder,
  mono = false,
  hint,
}: {
  label: string
  value: string
  onSave: (next: string) => void
  placeholder?: string
  mono?: boolean
  hint?: string
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)

  useEffect(() => {
    setDraft(value)
  }, [value])

  if (!editing) {
    return (
      <div className="setting-inline">
        <div className="setting-inline-label">
          <span>{label}</span>
          {hint ? <small>{hint}</small> : null}
        </div>
        <div className="setting-inline-value">
          <span className={mono ? 'mono' : undefined}>{value || '—'}</span>
          <button
            type="button"
            className="text-btn"
            onClick={() => {
              setDraft(value)
              setEditing(true)
            }}
          >
            <Pencil size={12} /> 修改
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="setting-inline editing">
      <div className="setting-inline-label">
        <span>{label}</span>
        {hint ? <small>{hint}</small> : null}
      </div>
      <div className="setting-inline-value">
        <input
          autoFocus
          value={draft}
          placeholder={placeholder}
          className={mono ? 'mono' : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setEditing(false)
            if (e.key === 'Enter') {
              onSave(draft.trim())
              setEditing(false)
            }
          }}
        />
        <button
          type="button"
          className="btn btn-primary tiny"
          onClick={() => {
            onSave(draft.trim())
            setEditing(false)
          }}
        >
          保存
        </button>
        <button type="button" className="text-btn" onClick={() => setEditing(false)}>
          取消
        </button>
      </div>
    </div>
  )
}

export function Settings({
  theme,
  onTheme,
  fontSize,
  onFontSize,
  onClose,
  onClearHistory,
  onToast,
}: {
  theme: 'dark' | 'light'
  onTheme: (t: 'dark' | 'light') => void
  fontSize: number
  onFontSize: (n: number) => void
  onClose: () => void
  onClearHistory: () => void
  onToast: (text: string) => void
}) {
  const [customFont, setCustomFont] = useState(false)
  const [fontDraft, setFontDraft] = useState(String(fontSize))
  const [keepaliveEnabled, setKeepaliveEnabled] = useState<boolean>(() =>
    loadState('keepaliveEnabled', true),
  )
  const [interval, setIntervalValue] = useState<number>(() =>
    loadState('keepaliveInterval', KEEPALIVE_INTERVAL_DEFAULT),
  )
  const [misses, setMisses] = useState<number>(() =>
    loadState('keepaliveMisses', KEEPALIVE_MAX_MISSES_DEFAULT),
  )
  const [customKeepalive, setCustomKeepalive] = useState(false)
  const [defaultPort, setDefaultPort] = useState<string>(() =>
    String(loadState('defaultPort', 22)),
  )
  const [defaultPath, setDefaultPath] = useState<string>(() =>
    loadState('defaultRemotePath', '~'),
  )
  const [defaultsOpen, setDefaultsOpen] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)

  const keepalive = resolveKeepalive(keepaliveEnabled, interval, misses)

  useEffect(() => {
    saveState('keepaliveEnabled', keepaliveEnabled)
  }, [keepaliveEnabled])

  useEffect(() => {
    saveState('keepaliveInterval', keepalive.intervalSeconds)
  }, [keepalive.intervalSeconds])

  useEffect(() => {
    saveState('keepaliveMisses', keepalive.maxMisses)
  }, [keepalive.maxMisses])

  useEffect(() => {
    saveState('defaultPort', Number(defaultPort) || 22)
  }, [defaultPort])

  useEffect(() => {
    saveState('defaultRemotePath', defaultPath || '~')
  }, [defaultPath])

  function applyCustomFont() {
    const next = clampTerminalFont(Number(fontDraft))
    onFontSize(next)
    setFontDraft(String(next))
    setCustomFont(false)
    onToast(`终端字号已设为 ${next}px`)
  }

  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="settings-sheet" role="dialog" aria-label="设置" aria-modal="true">
        <header className="settings-sheet-head">
          <span className="settings-sheet-icon">
            <Settings2 size={17} />
          </span>
          <div>
            <div className="settings-sheet-title">设置</div>
            <div className="settings-sheet-sub">常用选项放在明面上，改完立即生效</div>
          </div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="关闭设置">
            <X size={18} />
          </button>
        </header>

        <div className="settings-sheet-body">
          <section className="setting-group">
            <div className="setting-group-head">
              <h3>外观</h3>
              <span>只保存在本机</span>
            </div>
            <div className="choice-grid two">
              <button
                type="button"
                className={`choice-tile theme-choice ${theme === 'dark' ? 'on' : ''}`}
                aria-pressed={theme === 'dark'}
                onClick={() => onTheme('dark')}
              >
                <span className="choice-preview dark">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="choice-copy">
                  <Moon size={15} />
                  深色
                </span>
                {theme === 'dark' ? <Check size={15} className="choice-check" /> : null}
              </button>
              <button
                type="button"
                className={`choice-tile theme-choice ${theme === 'light' ? 'on' : ''}`}
                aria-pressed={theme === 'light'}
                onClick={() => onTheme('light')}
              >
                <span className="choice-preview light">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="choice-copy">
                  <Sun size={15} />
                  浅色
                </span>
                {theme === 'light' ? <Check size={15} className="choice-check" /> : null}
              </button>
            </div>
          </section>

          <section className="setting-group">
            <div className="setting-group-head">
              <h3>终端字号</h3>
              <span>当前 {fontSize}px</span>
            </div>
            <div className="choice-grid five">
              {FONT_PRESETS.map((size) => (
                <button
                  type="button"
                  key={size}
                  className={`choice-tile compact ${fontSize === size && !customFont ? 'on' : ''}`}
                  aria-pressed={fontSize === size}
                  onClick={() => {
                    onFontSize(size)
                    setCustomFont(false)
                  }}
                >
                  {size}px
                </button>
              ))}
              <button
                type="button"
                className={`choice-tile compact ${customFont ? 'on' : ''}`}
                onClick={() => {
                  setFontDraft(String(fontSize))
                  setCustomFont((value) => !value)
                }}
              >
                自定义
              </button>
            </div>
            {customFont ? (
              <div className="setting-inline editing" style={{ marginTop: 12 }}>
                <div className="setting-inline-label">
                  <span>自定义字号</span>
                  <small>{TERMINAL_FONT_MIN}–{TERMINAL_FONT_MAX}px</small>
                </div>
                <div className="setting-inline-value">
                  <input
                    autoFocus
                    type="number"
                    min={TERMINAL_FONT_MIN}
                    max={TERMINAL_FONT_MAX}
                    value={fontDraft}
                    className="mono"
                    onChange={(e) => setFontDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') applyCustomFont()
                      if (e.key === 'Escape') setCustomFont(false)
                    }}
                  />
                  <button type="button" className="btn btn-primary tiny" onClick={applyCustomFont}>
                    应用
                  </button>
                </div>
              </div>
            ) : null}
            <div className="setting-note">
              <Terminal size={12} /> 日志行会跟着缩放，命令历史也使用同一字号。
            </div>
          </section>

          <section className="setting-group">
            <button
              type="button"
              className={`setting-group-head as-button ${defaultsOpen ? 'open' : ''}`}
              aria-expanded={defaultsOpen}
              onClick={() => setDefaultsOpen((value) => !value)}
            >
              <h3>连接默认</h3>
              <span style={{ marginLeft: 'auto' }}>
                {keepalive.enabled ? `每 ${keepalive.intervalSeconds}s 保活` : '保活已关闭'}
                <span style={{ color: 'var(--text-4)' }}>· {defaultsOpen ? '收起' : '展开'}</span>
                <ChevronDown size={13} style={{ transform: defaultsOpen ? 'rotate(180deg)' : undefined }} />
              </span>
            </button>

            {defaultsOpen ? <>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>SSH 保活</span>
                <small>空闲时定时探测，连续丢失 {keepalive.maxMisses} 次才断开</small>
              </div>
              <div className="choice-grid two inline-choices">
                <button
                  type="button"
                  className={`choice-tile compact ${keepaliveEnabled ? 'on' : ''}`}
                  aria-pressed={keepaliveEnabled}
                  onClick={() => setKeepaliveEnabled(true)}
                >
                  开启
                </button>
                <button
                  type="button"
                  className={`choice-tile compact ${!keepaliveEnabled ? 'on' : ''}`}
                  aria-pressed={!keepaliveEnabled}
                  onClick={() => setKeepaliveEnabled(false)}
                >
                  关闭
                </button>
              </div>
            </div>

            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>保活间隔</span>
                <small>原程序范围 5–3600 秒，默认 30 秒</small>
              </div>
              <div className="choice-grid four inline-choices">
                {INTERVAL_PRESETS.map((value) => (
                  <button
                    type="button"
                    key={value}
                    className={`choice-tile compact ${!customKeepalive && interval === value ? 'on' : ''}`}
                    aria-pressed={interval === value}
                    onClick={() => {
                      setIntervalValue(value)
                      setCustomKeepalive(false)
                    }}
                  >
                    {value}s
                  </button>
                ))}
                <button
                  type="button"
                  className={`choice-tile compact ${customKeepalive ? 'on' : ''}`}
                  onClick={() => setCustomKeepalive((value) => !value)}
                >
                  自定义
                </button>
              </div>
            </div>

            {customKeepalive ? (
              <div className="setting-inline editing">
                <div className="setting-inline-label">
                  <span>自定义保活</span>
                  <small>间隔 5–3600 秒 · 最大丢失 1–32 次</small>
                </div>
                <div className="setting-inline-value">
                  <label className="mini-field">
                    <span>间隔</span>
                    <input
                      type="number"
                      min={5}
                      max={3600}
                      value={interval}
                      className="mono"
                      onChange={(e) => setIntervalValue(Number(e.target.value))}
                      onBlur={() => setIntervalValue((value) => resolveKeepalive(true, value, misses).intervalSeconds)}
                    />
                  </label>
                  <label className="mini-field">
                    <span>丢失</span>
                    <input
                      type="number"
                      min={1}
                      max={32}
                      value={misses}
                      className="mono"
                      onChange={(e) => setMisses(Number(e.target.value))}
                      onBlur={() => setMisses((value) => resolveKeepalive(true, interval, value).maxMisses)}
                    />
                  </label>
                </div>
              </div>
            ) : null}

            <InlineEdit
              label="默认端口"
              value={defaultPort}
              mono
              placeholder="22"
              hint="新建 SSH 连接时预填"
              onSave={(next) => {
                const port = Number(next)
                setDefaultPort(String(port > 0 && port < 65536 ? Math.round(port) : 22))
              }}
            />

            <InlineEdit
              label="默认远程路径"
              value={defaultPath}
              mono
              placeholder="~"
              hint="打开文件传输时先进入这里"
              onSave={(next) => setDefaultPath(next || '~')}
            />
            </> : null}
          </section>

          <section className="setting-group">
            <div className="setting-group-head">
              <h3>命令历史</h3>
              <span>自动记录</span>
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>保留规则</span>
                <small>空白命令不保存，同一命令只留最新</small>
              </div>
              <div className="setting-inline-value">
                <span className="mono">
                  最多 {COMMAND_HISTORY_LIMIT} 条 · 面板显示 {COMMAND_HISTORY_UI_LIMIT} 条
                </span>
              </div>
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>清空全部历史</span>
                <small>此操作不可撤销</small>
              </div>
              <div className="setting-inline-value">
                <button
                  type="button"
                  className="btn btn-ghost tiny danger-text"
                  onClick={() => {
                    onClearHistory()
                    onToast('命令历史已清空')
                  }}
                >
                  <Trash2 size={12} /> 清空
                </button>
              </div>
            </div>
          </section>

          <section className="setting-group advanced">
            <button
              type="button"
              className={`setting-group-head as-button ${advancedOpen ? 'open' : ''}`}
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((value) => !value)}
            >
              <h3>高级信息</h3>
              <span style={{ marginLeft: 'auto' }}>
                {advancedOpen ? '收起' : '展开'}
                <ChevronDown size={13} style={{ transform: advancedOpen ? 'rotate(180deg)' : undefined }} />
              </span>
            </button>
            {advancedOpen ? (
              <div className="settings-advanced">
                <div>
                  <span>终端字号范围</span>
                  <b>
                    {TERMINAL_FONT_MIN}–{TERMINAL_FONT_MAX}px
                  </b>
                </div>
                <div>
                  <span>SSH 保活范围</span>
                  <b>5–3600s / 1–32 次</b>
                </div>
                <div>
                  <span>当前保活策略</span>
                  <b>
                    {keepalive.enabled
                      ? `${keepalive.intervalSeconds}s · ${keepalive.maxMisses} 次`
                      : '关闭'}
                  </b>
                </div>
                <div>
                  <span>构建版本</span>
                  <b>DebugInSSH v1.0.0</b>
                </div>
                <p>
                  网页版使用演示连接与日志，真实 SSH / SFTP 传输需要在桌面壳中接入。所有设置和演示数据都保存在这台设备的浏览器里。
                </p>
              </div>
            ) : null}
          </section>
        </div>

        <footer className="settings-sheet-foot">
          <span className="settings-saved">
            <Check size={13} /> 设置自动保存
          </span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            完成
          </button>
        </footer>
      </div>
    </div>
  )
}
