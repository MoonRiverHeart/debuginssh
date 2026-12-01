import { useEffect, useRef, useState } from 'react'
import { APP_VERSION } from '../version'
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Image as ImageIcon,
  Lock,
  Moon,
  Pencil,
  Settings2,
  Sparkles,
  Sun,
  Terminal,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import {
  AUTO_CHECK_UPDATES_DEFAULT,
  BASIC_LOGGING_ENABLED_DEFAULT,
  clampTerminalFont,
  clampTerminalFontWeight,
  COMMAND_HISTORY_LIMIT,
  COMMAND_HISTORY_UI_LIMIT,
  COMMAND_SEND_SELECTED_LIMIT,
  DIAGNOSTIC_LOG_DEFAULTS_VERSION,
  IDLE_LOCK_MINUTES_ALLOWED,
  LOG_CATEGORIES,
  LOG_CATEGORY_LABELS,
  defaultLogCategories,
  logCategoryMask,
  migrateLogCategories,
  normalizeLogCategories,
  type LogCategorySettings,
  KEEPALIVE_INTERVAL_DEFAULT,
  KEEPALIVE_MAX_MISSES_DEFAULT,
  MONITORING_DEFAULT_INTERVAL_SECONDS,
  MONITORING_INTERVAL_CHOICES,
  MONITORING_METRIC_LABELS,
  MONITORING_METRIC_ORDER,
  moveOverviewSection,
  normalizeDiagnosticLogDefaultsVersion,
  normalizePort,
  OVERVIEW_SECTION_DESCRIPTIONS,
  OVERVIEW_SECTION_LABELS,
  RECONNECT_ATTEMPTS_UI_MAX,
  RECONNECT_BACKOFF_EXPONENT_CAP,
  RECONNECT_INITIAL_DELAY_DEFAULT_MS,
  RECONNECT_INITIAL_DELAY_MAX_MS,
  RECONNECT_INITIAL_DELAY_MIN_MS,
  RECONNECT_MAX_DELAY_CEILING_MS,
  RECONNECT_MAX_DELAY_FLOOR_MS,
  reconnectBackoff,
  resolveKeepalive,
  resolveReconnectPolicy,
  SEND_SCOPE_DEFAULT,
  SEND_SCOPE_LABELS,
  SEND_SCOPES,
  TERMINAL_FONT_MAX,
  TERMINAL_FONT_MIN,
  TERMINAL_FONT_WEIGHT_DEFAULT,
  TERMINAL_FONT_WEIGHTS,
  TERMINAL_RENDERERS,
  TERMINAL_RENDERER_FALLBACK,
  DEFAULT_UPDATE_CHANNEL,
  UPDATE_CHANNELS,
  toggleOverviewSection,
  type MonitoringSettings,
  type OverviewPreferences,
  type TerminalRenderer,
  type UpdateChannel,
} from '../mechanics'
import { loadState, saveState } from '../storage'
import {
  AI_BEAUTIFY_TIMEOUT_DEFAULT,
  AI_COMMAND_DEFAULT,
  AI_TIMEOUT_DEFAULT,
  AI_TIMEOUT_MAX,
  AI_TIMEOUT_MIN,
  BACKGROUND_BLUR_MAX,
  BACKGROUND_OPACITY_MAX,
  TERMINAL_LINE_HEIGHT_MAX,
  TERMINAL_LINE_HEIGHT_MIN,
  TERMINAL_LINE_HEIGHT_PRESETS,
  clampAiTimeout,
  clampBackgroundBlur,
  clampBackgroundOpacity,
  clampLineHeight,
  normalizeStoredPort,
} from '../features'
import type { AiAnalysisSettings, BackgroundSettings } from '../types'
import { readBackgroundImage } from '../background'

const FONT_PRESETS = [12, 13, 14, 15, 16]
const FONT_WEIGHT_LABELS: Record<number, string> = { 400: '常规', 500: '中等', 600: '半粗' }
const TERMINAL_RENDERER_LABELS: Record<TerminalRenderer, { title: string; note: string }> = {
  webgl: { title: 'WebGL', note: 'GPU 合成（原版默认）' },
  dom: { title: 'DOM', note: '普通文档（回退值）' },
}
const UPDATE_CHANNEL_LABELS: Record<UpdateChannel, { title: string; note: string }> = {
  beta: { title: 'Beta', note: '原版默认' },
  stable: { title: 'Stable', note: '稳定版' },
}
const MONITORING_INTERVAL_PRESETS = MONITORING_INTERVAL_CHOICES
const INTERVAL_PRESETS = [15, 30, 60, 120]
const MISS_PRESETS = [2, 3, 5, 8]
const RECONNECT_INITIAL_PRESETS = [500, 1000, 2000, 5000]
const RECONNECT_MAX_PRESETS = [30_000, 60_000, 120_000, 300_000]

function formatDelay(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  if (ms % 1000 === 0) return `${ms / 1000}s`
  return `${(ms / 1000).toFixed(1)}s`
}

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
  fontWeight,
  onFontWeight,
  terminalRenderer,
  onTerminalRenderer,
  updateChannel,
  onUpdateChannel,
  overview,
  onOverviewChange,
  monitoring,
  onMonitoringChange,
  idleLockMinutes,
  onIdleLockMinutes,
  lineHeight,
  onLineHeight,
  background,
  onBackgroundChange,
  errorSound,
  onErrorSound,
  ai,
  onAiChange,
  onExportConfig,
  onImportConfig,
  onLockNow,
  onClose,
  onClearHistory,
  savedPasswordCount,
  onClearSavedPasswords,
  onToast,
}: {
  theme: 'dark' | 'light'
  onTheme: (t: 'dark' | 'light') => void
  fontSize: number
  onFontSize: (n: number) => void
  fontWeight: number
  onFontWeight: (n: number) => void
  terminalRenderer: TerminalRenderer
  onTerminalRenderer: (value: TerminalRenderer) => void
  updateChannel: UpdateChannel
  onUpdateChannel: (value: UpdateChannel) => void
  overview: OverviewPreferences
  onOverviewChange: (next: OverviewPreferences) => void
  monitoring: MonitoringSettings
  onMonitoringChange: (next: MonitoringSettings) => void
  idleLockMinutes: number
  onIdleLockMinutes: (minutes: number) => void
  lineHeight: number
  onLineHeight: (value: number) => void
  background: BackgroundSettings
  onBackgroundChange: (next: BackgroundSettings) => void
  errorSound: boolean
  onErrorSound: (on: boolean) => void
  ai: AiAnalysisSettings
  onAiChange: (next: AiAnalysisSettings) => void
  onExportConfig: () => void
  onImportConfig: (file: File) => void
  onLockNow: () => void
  onClose: () => void
  onClearHistory: () => void
  savedPasswordCount: number
  onClearSavedPasswords: () => void
  onToast: (text: string) => void
}) {
  const [customFont, setCustomFont] = useState(false)
  const [fontDraft, setFontDraft] = useState(String(fontSize))
  const [keepaliveEnabled, setKeepaliveEnabled] = useState<boolean>(() => {
    /* Native zero interval means "off"; reflect that in the toggle. */
    const storedInterval = loadState('keepaliveInterval', KEEPALIVE_INTERVAL_DEFAULT)
    return loadState('keepaliveEnabled', true) && Number(storedInterval) > 0
  })
  const [interval, setIntervalValue] = useState<number>(() =>
    loadState('keepaliveInterval', KEEPALIVE_INTERVAL_DEFAULT),
  )
  const [misses, setMisses] = useState<number>(() =>
    loadState('keepaliveMisses', KEEPALIVE_MAX_MISSES_DEFAULT),
  )
  const [customKeepalive, setCustomKeepalive] = useState(false)
  const [reconnectOn, setReconnectOn] = useState<boolean>(() =>
    loadState('reconnectEnabled', false),
  )
  const [attempts, setAttempts] = useState<number>(() =>
    loadState('reconnectAttempts', 3),
  )
  const [initialDelay, setInitialDelay] = useState<number>(() =>
    loadState('reconnectInitialDelayMs', RECONNECT_INITIAL_DELAY_DEFAULT_MS),
  )
  const [maxDelay, setMaxDelay] = useState<number>(() =>
    loadState('reconnectMaxDelayMs', RECONNECT_MAX_DELAY_FLOOR_MS),
  )
  const [customReconnect, setCustomReconnect] = useState(false)
  const [defaultPort, setDefaultPort] = useState<string>(() =>
    String(loadState('defaultPort', 22)),
  )
  const [defaultPath, setDefaultPath] = useState<string>(() =>
    loadState('defaultRemotePath', ''),
  )
  const [defaultsOpen, setDefaultsOpen] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [autoCheckUpdates, setAutoCheckUpdates] = useState<boolean>(() =>
    loadState('autoCheckUpdates', AUTO_CHECK_UPDATES_DEFAULT),
  )
  const [basicLogging, setBasicLogging] = useState<boolean>(() =>
    loadState('basicLoggingEnabled', BASIC_LOGGING_ENABLED_DEFAULT),
  )
  const [logCategories, setLogCategories] = useState<LogCategorySettings>(() =>
    migrateLogCategories(
      loadState('logCategories', defaultLogCategories()),
      loadState('diagnosticLogDefaultsVersion', 0),
    ),
  )
  const diagnosticVersion = normalizeDiagnosticLogDefaultsVersion(
    loadState('diagnosticLogDefaultsVersion', DIAGNOSTIC_LOG_DEFAULTS_VERSION),
  )
  const backgroundInputRef = useRef<HTMLInputElement>(null)
  const configInputRef = useRef<HTMLInputElement>(null)
  const [backgroundBusy, setBackgroundBusy] = useState(false)

  const keepalive = resolveKeepalive(keepaliveEnabled, interval, misses)
  const reconnect = resolveReconnectPolicy(reconnectOn, attempts, initialDelay, maxDelay)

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
    saveState('autoCheckUpdates', autoCheckUpdates)
  }, [autoCheckUpdates])

  useEffect(() => {
    saveState('basicLoggingEnabled', basicLogging)
  }, [basicLogging])

  useEffect(() => {
    saveState('logCategories', normalizeLogCategories(logCategories))
  }, [logCategories])

  useEffect(() => {
    saveState('diagnosticLogDefaultsVersion', DIAGNOSTIC_LOG_DEFAULTS_VERSION)
  }, [])

  useEffect(() => {
    saveState('reconnectEnabled', reconnectOn)
  }, [reconnectOn])

  useEffect(() => {
    saveState('reconnectAttempts', reconnect.maxAttempts)
  }, [reconnect.maxAttempts])

  useEffect(() => {
    saveState('reconnectInitialDelayMs', reconnect.initialDelayMs)
  }, [reconnect.initialDelayMs])

  useEffect(() => {
    saveState('reconnectMaxDelayMs', reconnect.maxDelayMs)
  }, [reconnect.maxDelayMs])

  useEffect(() => {
    saveState('defaultPort', normalizeStoredPort(defaultPort))
  }, [defaultPort])

  useEffect(() => {
    saveState('defaultRemotePath', defaultPath)
  }, [defaultPath])

  async function pickBackground(file: File) {
    setBackgroundBusy(true)
    try {
      const image = await readBackgroundImage(file)
      onBackgroundChange({ ...background, image })
      onToast('背景图片已应用，可以继续调整透明度和模糊')
    } catch (error) {
      onToast(error instanceof Error ? error.message : '背景图片读取失败')
    } finally {
      setBackgroundBusy(false)
      if (backgroundInputRef.current) backgroundInputRef.current.value = ''
    }
  }

  function applyCustomFont() {
    const next = clampTerminalFont(Number(fontDraft))
    onFontSize(next)
    setFontDraft(String(next))
    setCustomFont(false)
    onToast(`终端字号已设为 ${next}px`)
  }

  function updateMonitoring(patch: Partial<MonitoringSettings>) {
    onMonitoringChange({ ...monitoring, ...patch })
  }

  function toggleMonitoringMetric(metric: string) {
    const selected = monitoring.metrics.includes(metric)
      ? monitoring.metrics.filter((value) => value !== metric)
      : [...monitoring.metrics, metric]
    updateMonitoring({ metrics: selected })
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
              <h3>页面背景</h3>
              <span>{background.image ? '已启用自定义图片' : '默认纯色'}</span>
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>背景图片</span>
                <small>支持 JPG / PNG / WebP，自动压缩后只保存在本机</small>
              </div>
              <div className="setting-inline-value">
                <input
                  ref={backgroundInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (file) void pickBackground(file)
                  }}
                />
                <button
                  type="button"
                  className="btn btn-ghost tiny"
                  disabled={backgroundBusy}
                  onClick={() => backgroundInputRef.current?.click()}
                >
                  <ImageIcon size={12} /> {backgroundBusy ? '处理中…' : background.image ? '更换图片' : '选择图片'}
                </button>
                {background.image ? (
                  <button
                    type="button"
                    className="btn btn-ghost tiny danger-text"
                    onClick={() => onBackgroundChange({ ...background, image: '' })}
                  >
                    <Trash2 size={12} /> 移除
                  </button>
                ) : null}
              </div>
            </div>
            {background.image ? (
              <>
                <div className="setting-inline">
                  <div className="setting-inline-label">
                    <span>透明度</span>
                    <small>{Math.round(background.opacity * 100)}% · 越低越不抢文字</small>
                  </div>
                  <div className="setting-inline-value bg-slider">
                    <input
                      type="range"
                      min={0}
                      max={BACKGROUND_OPACITY_MAX * 100}
                      step={1}
                      value={Math.round(background.opacity * 100)}
                      aria-label="背景图片透明度"
                      onChange={(event) =>
                        onBackgroundChange({
                          ...background,
                          opacity: clampBackgroundOpacity(Number(event.target.value) / 100),
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-inline">
                  <div className="setting-inline-label">
                    <span>模糊</span>
                    <small>{background.blur}px · 让背景退到内容后面</small>
                  </div>
                  <div className="setting-inline-value bg-slider">
                    <input
                      type="range"
                      min={0}
                      max={BACKGROUND_BLUR_MAX}
                      step={1}
                      value={background.blur}
                      aria-label="背景图片模糊"
                      onChange={(event) =>
                        onBackgroundChange({
                          ...background,
                          blur: clampBackgroundBlur(Number(event.target.value)),
                        })
                      }
                    />
                  </div>
                </div>
              </>
            ) : null}
            <div className="setting-note">
              背景层固定在窗口最底层，不影响终端、弹窗和文字对比度；透明度和模糊可以随时调整。
            </div>
          </section>

          <section className="setting-group">
            <div className="setting-group-head">
              <h3>概览</h3>
              <span>4 个原生区块 · 顺序可调</span>
            </div>
            <div className="overview-order-list">
              {overview.order.map((section, index) => {
                const on = overview.visible[section]
                return (
                  <div className={`overview-order-row ${on ? 'on' : ''}`} key={section}>
                    <button
                      type="button"
                      data-testid={`overview-toggle-${section}`}
                      className={`overview-toggle ${on ? 'on' : ''}`}
                      aria-pressed={on}
                      onClick={() => onOverviewChange(toggleOverviewSection(overview, section))}
                    >
                      <span className={`metric-dot ${on ? 'on' : ''}`} />
                      <span className="overview-order-copy">
                        <b>{OVERVIEW_SECTION_LABELS[section]}</b>
                        <small>{OVERVIEW_SECTION_DESCRIPTIONS[section]}</small>
                      </span>
                    </button>
                    <div className="overview-order-moves">
                      <button
                        type="button"
                        className="mini-btn"
                        disabled={index === 0}
                        aria-label={`上移${OVERVIEW_SECTION_LABELS[section]}`}
                        onClick={() => onOverviewChange(moveOverviewSection(overview, section, -1))}
                      >
                        <ChevronUp size={13} />
                      </button>
                      <button
                        type="button"
                        className="mini-btn"
                        disabled={index === overview.order.length - 1}
                        aria-label={`下移${OVERVIEW_SECTION_LABELS[section]}`}
                        onClick={() => onOverviewChange(moveOverviewSection(overview, section, 1))}
                      >
                        <ChevronDown size={13} />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="setting-note">
              原生规则：区块 id 只能是 stats / recent / allConnections / quickActions。
              未知项与重复项会被丢弃，缺失项按 stats → recent → allConnections → quickActions
              补回；新安装默认只打开「最近连接」，其他区块由你按需开启。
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
            <div className="setting-group-head">
              <h3>终端字重</h3>
              <span>当前 {fontWeight}</span>
            </div>
            <div className="choice-grid three">
              {TERMINAL_FONT_WEIGHTS.map((weight) => (
                <button
                  type="button"
                  key={weight}
                  data-testid={`font-weight-${weight}`}
                  className={`choice-tile compact ${fontWeight === weight ? 'on' : ''}`}
                  aria-pressed={fontWeight === weight}
                  onClick={() => onFontWeight(clampTerminalFontWeight(weight))}
                >
                  {FONT_WEIGHT_LABELS[weight]}
                  <small className="mono">{weight}</small>
                </button>
              ))}
            </div>
            <div className="setting-note">
              原版只接受 400 / 500 / 600，保存的其他值会归一为 {TERMINAL_FONT_WEIGHT_DEFAULT}（常规）。
            </div>
          </section>

          <section className="setting-group">
            <div className="setting-group-head">
              <h3>终端渲染器</h3>
              <span>当前 {terminalRenderer}</span>
            </div>
            <div className="choice-grid two">
              {TERMINAL_RENDERERS.map((renderer) => (
                <button
                  type="button"
                  key={renderer}
                  data-testid={`terminal-renderer-${renderer}`}
                  className={`choice-tile compact ${terminalRenderer === renderer ? 'on' : ''}`}
                  aria-pressed={terminalRenderer === renderer}
                  onClick={() => onTerminalRenderer(renderer)}
                >
                  {TERMINAL_RENDERER_LABELS[renderer].title}
                  <small>{TERMINAL_RENDERER_LABELS[renderer].note}</small>
                </button>
              ))}
            </div>
            <div className="setting-note">
              原版 terminalRenderer（UiPreferences +0x30）默认 webgl；保存的值不是 webgl 时归一为 {TERMINAL_RENDERER_FALLBACK}。
              网页版把 webgl 映射为 GPU 合成的日志滚动层，dom 使用普通文档渲染。
            </div>
          </section>

          <section className="setting-group">
            <div className="setting-group-head">
              <h3>终端行距</h3>
              <span>当前 {lineHeight.toFixed(2)}×</span>
            </div>
            <div className="choice-grid four">
              {TERMINAL_LINE_HEIGHT_PRESETS.map((value) => (
                <button
                  type="button"
                  key={value}
                  data-testid={`line-height-${value}`}
                  className={`choice-tile compact ${Math.abs(lineHeight - value) < 0.005 ? 'on' : ''}`}
                  aria-pressed={Math.abs(lineHeight - value) < 0.005}
                  onClick={() => onLineHeight(value)}
                >
                  {value === TERMINAL_LINE_HEIGHT_PRESETS[0] ? '最窄' : `${value}×`}
                  <small className="mono">{value}</small>
                </button>
              ))}
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>自定义行距</span>
                <small>{TERMINAL_LINE_HEIGHT_MIN}–{TERMINAL_LINE_HEIGHT_MAX}×，默认最窄，只留出辨认行与行的空隙</small>
              </div>
              <div className="setting-inline-value bg-slider">
                <input
                  type="range"
                  min={TERMINAL_LINE_HEIGHT_MIN * 100}
                  max={TERMINAL_LINE_HEIGHT_MAX * 100}
                  step={1}
                  value={Math.round(lineHeight * 100)}
                  aria-label="终端行距"
                  onChange={(event) => onLineHeight(clampLineHeight(Number(event.target.value) / 100))}
                />
              </div>
            </div>
            <div className="setting-note">
              <Terminal size={12} /> 行距只影响日志与终端输出，不影响按钮和标题；默认 1.12× 比原版更紧凑。
            </div>
          </section>

          <section className="setting-group">
            <div className="setting-group-head">
              <h3>命令发送范围</h3>
              <span>原版默认 · {SEND_SCOPE_LABELS[SEND_SCOPE_DEFAULT]}</span>
            </div>
            <div className="choice-grid three">
              {SEND_SCOPES.map((scope) => (
                <div
                  key={scope}
                  className={`choice-tile compact ${scope === SEND_SCOPE_DEFAULT ? 'on' : ''}`}
                >
                  {SEND_SCOPE_LABELS[scope]}
                  <small className="mono">{scope}</small>
                </div>
              ))}
            </div>
            <div className="setting-note">
              原版把发送范围存为 <code>selected-ssh</code> / <code>current</code> /{' '}
              <code>all-ssh</code>；缺少或非法时回落到 <code>{SEND_SCOPE_DEFAULT}</code>。
              已选标签写入前会过滤空值并截到 {COMMAND_SEND_SELECTED_LIMIT} 个。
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

            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>自动重连</span>
                <small>原程序默认关闭（mode 默认 none）</small>
              </div>
              <div className="choice-grid two inline-choices">
                <button
                  type="button"
                  data-testid="reconnect-on"
                  className={`choice-tile compact ${reconnectOn ? 'on' : ''}`}
                  aria-pressed={reconnectOn}
                  onClick={() => setReconnectOn(true)}
                >
                  开启
                </button>
                <button
                  type="button"
                  className={`choice-tile compact ${!reconnectOn ? 'on' : ''}`}
                  aria-pressed={!reconnectOn}
                  onClick={() => setReconnectOn(false)}
                >
                  关闭
                </button>
              </div>
            </div>

            {reconnectOn ? <>
              <div className="setting-inline">
                <div className="setting-inline-label">
                  <span>最大尝试次数</span>
                  <small>0 次等于关闭 · 最多 {RECONNECT_ATTEMPTS_UI_MAX} 次</small>
                </div>
                <div className="setting-inline-value">
                  <label className="mini-field">
                    <span>次数</span>
                    <input
                      type="number"
                      min={1}
                      max={RECONNECT_ATTEMPTS_UI_MAX}
                      value={attempts}
                      className="mono"
                      onChange={(e) => setAttempts(Number(e.target.value))}
                      onBlur={() => setAttempts((value) => resolveReconnectPolicy(true, value, initialDelay, maxDelay).maxAttempts)}
                    />
                  </label>
                  <span className="mono">{reconnect.maxAttempts} 次</span>
                </div>
              </div>

              <div className="setting-inline">
                <div className="setting-inline-label">
                  <span>初始延迟</span>
                  <small>250ms–300s · 默认 2s</small>
                </div>
                <div className="choice-grid four inline-choices">
                  {RECONNECT_INITIAL_PRESETS.map((value) => (
                    <button
                      type="button"
                      key={value}
                      className={`choice-tile compact ${!customReconnect && reconnect.initialDelayMs === value ? 'on' : ''}`}
                      aria-pressed={reconnect.initialDelayMs === value}
                      onClick={() => {
                        setInitialDelay(value)
                        setCustomReconnect(false)
                      }}
                    >
                      {formatDelay(value)}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`choice-tile compact ${customReconnect ? 'on' : ''}`}
                    onClick={() => setCustomReconnect((value) => !value)}
                  >
                    自定义
                  </button>
                </div>
              </div>

              {customReconnect ? (
                <div className="setting-inline editing">
                  <div className="setting-inline-label">
                    <span>自定义退避</span>
                    <small>{RECONNECT_INITIAL_DELAY_MIN_MS}–{RECONNECT_INITIAL_DELAY_MAX_MS}ms · 最大延迟 ≥ 初始延迟</small>
                  </div>
                  <div className="setting-inline-value">
                    <label className="mini-field">
                      <span>初始</span>
                      <input
                        type="number"
                        min={RECONNECT_INITIAL_DELAY_MIN_MS}
                        max={RECONNECT_INITIAL_DELAY_MAX_MS}
                        step={50}
                        value={initialDelay}
                        className="mono"
                        onChange={(e) => setInitialDelay(Number(e.target.value))}
                        onBlur={() => setInitialDelay((value) => resolveReconnectPolicy(true, attempts, value, maxDelay).initialDelayMs)}
                      />
                    </label>
                    <label className="mini-field">
                      <span>最大</span>
                      <input
                        type="number"
                        min={RECONNECT_MAX_DELAY_FLOOR_MS}
                        max={RECONNECT_MAX_DELAY_CEILING_MS}
                        step={1000}
                        value={maxDelay}
                        className="mono"
                        onChange={(e) => setMaxDelay(Number(e.target.value))}
                        onBlur={() => setMaxDelay((value) => resolveReconnectPolicy(true, attempts, initialDelay, value).maxDelayMs)}
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <div className="setting-inline">
                  <div className="setting-inline-label">
                    <span>最大延迟</span>
                    <small>封顶 300s，且不低于初始延迟</small>
                  </div>
                  <div className="choice-grid four inline-choices">
                    {RECONNECT_MAX_PRESETS.map((value) => (
                      <button
                        type="button"
                        key={value}
                        className={`choice-tile compact ${reconnect.maxDelayMs === Math.max(reconnect.initialDelayMs, value) ? 'on' : ''}`}
                        aria-pressed={reconnect.maxDelayMs === Math.max(reconnect.initialDelayMs, value)}
                        onClick={() => setMaxDelay(value)}
                      >
                        {formatDelay(value)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="backoff-preview" data-testid="backoff-preview">
                <div className="backoff-head">
                  <span>退避序列</span>
                  <small>初始 × 2^(n−1) · 指数封顶 2^{RECONNECT_BACKOFF_EXPONENT_CAP}</small>
                </div>
                <div className="backoff-chips">
                  {reconnectBackoff(reconnect, Math.min(4, Math.max(1, reconnect.maxAttempts))).map((ms, index) => (
                    <span className="backoff-chip" key={index}>
                      <b>#{index + 1}</b>
                      {formatDelay(ms)}
                    </span>
                  ))}
                </div>
              </div>
            </> : null}

            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>资源监控</span>
                <small>
                  原版默认开启 · 每 {MONITORING_DEFAULT_INTERVAL_SECONDS}s ·{' '}
                  {monitoring.metrics.length}/{MONITORING_METRIC_ORDER.length} 项
                </small>
              </div>
              <div className="choice-grid two inline-choices">
                <button
                  type="button"
                  data-testid="monitoring-on"
                  className={`choice-tile compact ${monitoring.enabled ? 'on' : ''}`}
                  aria-pressed={monitoring.enabled}
                  onClick={() => updateMonitoring({ enabled: true })}
                >
                  开启
                </button>
                <button
                  type="button"
                  data-testid="monitoring-off"
                  className={`choice-tile compact ${!monitoring.enabled ? 'on' : ''}`}
                  aria-pressed={!monitoring.enabled}
                  onClick={() => updateMonitoring({ enabled: false })}
                >
                  关闭
                </button>
              </div>
            </div>

            {monitoring.enabled ? <>
              <div className="setting-inline">
                <div className="setting-inline-label">
                  <span>采样间隔</span>
                  <small>默认 1 秒 · 原生只接受 1/5/15/30/60 秒 · 当前每 {monitoring.intervalSeconds}s</small>
                </div>
                <div className="choice-grid five inline-choices">
                  {MONITORING_INTERVAL_PRESETS.map((seconds) => (
                    <button
                      type="button"
                      key={seconds}
                      data-testid={`monitoring-interval-${seconds}`}
                      className={`choice-tile compact ${monitoring.intervalSeconds === seconds ? 'on' : ''}`}
                      aria-pressed={monitoring.intervalSeconds === seconds}
                      onClick={() => updateMonitoring({ intervalSeconds: seconds })}
                    >
                      {seconds}s
                    </button>
                  ))}
                </div>
              </div>

              <div className="setting-inline">
                <div className="setting-inline-label">
                  <span>监控指标</span>
                  <small>默认 7 项；GPU 四项在原生顺序里但默认关闭</small>
                </div>
                <div className="metric-grid">
                  {MONITORING_METRIC_ORDER.map((metric) => {
                    const on = monitoring.metrics.includes(metric)
                    return (
                      <button
                        type="button"
                        key={metric}
                        data-testid={`monitoring-metric-${metric}`}
                        className={`metric-chip ${on ? 'on' : ''}`}
                        aria-pressed={on}
                        onClick={() => toggleMonitoringMetric(metric)}
                      >
                        <span className={`metric-dot ${on ? 'on' : ''}`} />
                        {MONITORING_METRIC_LABELS[metric]}
                        <small className="mono">{metric}</small>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="setting-note">
                原生规则：type 必须是 ssh，deviceMode 不能是 network-device；
                enableExecChannel=false 时监控关闭；enableResourceMonitoring 缺省视为开启。
                指标顺序固定为 load → cpu → memory → swap → disk → gpu → gpuMemory → gpuTemp →
                gpuPower → processes → network。
              </div>
            </> : null}

            <InlineEdit
              label="默认端口"
              value={defaultPort}
              mono
              placeholder="22"
              hint="新建连接时预填 · 0 表示按协议自动（SSH 22 / Telnet 23 / FTP 21）"
              onSave={(next) => {
                setDefaultPort(String(normalizeStoredPort(next)))
              }}
            />

            <InlineEdit
              label="默认远程路径"
              value={defaultPath}
              mono
              placeholder="留空 = 按协议"
              hint="留空按原版 initial_remote_path_for_profile（0x1e53200）：SSH「.」/ FTP「/」/ Telnet 空"
              onSave={(next) => setDefaultPath(next.trim())}
            />
            </> : null}
          </section>

          <section className="setting-group">
            <div className="setting-group-head">
              <h3>错误提示音</h3>
              <span>默认关闭</span>
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>出现 ERROR 时轻响一声</span>
                <small>很短、音量低，2 秒内最多一次；不会打断正在输入的命令</small>
              </div>
              <div className="choice-grid two inline-choices">
                <button
                  type="button"
                  data-testid="error-sound-on"
                  className={`choice-tile compact ${errorSound ? 'on' : ''}`}
                  aria-pressed={errorSound}
                  onClick={() => {
                    onErrorSound(true)
                    onToast('已开启错误提示音')
                  }}
                >
                  <Volume2 size={13} /> 开启
                </button>
                <button
                  type="button"
                  data-testid="error-sound-off"
                  className={`choice-tile compact ${!errorSound ? 'on' : ''}`}
                  aria-pressed={!errorSound}
                  onClick={() => {
                    onErrorSound(false)
                    onToast('已关闭错误提示音')
                  }}
                >
                  <VolumeX size={13} /> 关闭
                </button>
              </div>
            </div>
            <div className="setting-note">
              提示音使用浏览器自己的音频接口生成，不加载外部声音文件；默认关闭，避免打断工作。
            </div>
          </section>

          <section className="setting-group">
            <div className="setting-group-head">
              <h3>AI 分析（DSH 无头模式）</h3>
              <span>{ai.enabled ? '已启用' : '未启用'}</span>
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>允许一键分析</span>
                <small>在命令单元或暂存区点「AI 分析」，调用本机已安装并登录的 dsh</small>
              </div>
              <div className="choice-grid two inline-choices">
                <button
                  type="button"
                  data-testid="ai-on"
                  className={`choice-tile compact ${ai.enabled ? 'on' : ''}`}
                  aria-pressed={ai.enabled}
                  onClick={() => onAiChange({ ...ai, enabled: true })}
                >
                  开启
                </button>
                <button
                  type="button"
                  data-testid="ai-off"
                  className={`choice-tile compact ${!ai.enabled ? 'on' : ''}`}
                  aria-pressed={!ai.enabled}
                  onClick={() => onAiChange({ ...ai, enabled: false })}
                >
                  关闭
                </button>
              </div>
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>无头模式命令</span>
                <small>默认 `dsh headless`；任务文本通过标准输入传入</small>
              </div>
              <div className="setting-inline-value ai-command-field">
                <input
                  className="mono"
                  value={ai.command}
                  placeholder={AI_COMMAND_DEFAULT}
                  aria-label="DSH 无头模式命令"
                  onChange={(event) => onAiChange({ ...ai, command: event.target.value })}
                  onBlur={() => {
                    if (!ai.command.trim()) onAiChange({ ...ai, command: AI_COMMAND_DEFAULT })
                  }}
                />
              </div>
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>分析超时</span>
                <small>
                  读取日志并给出排查建议，默认 {AI_TIMEOUT_DEFAULT} 秒；{AI_TIMEOUT_MIN}–{AI_TIMEOUT_MAX} 秒
                </small>
              </div>
              <div className="setting-inline-value">
                <label className="mini-field">
                  <span>秒</span>
                  <input
                    type="number"
                    min={AI_TIMEOUT_MIN}
                    max={AI_TIMEOUT_MAX}
                    value={ai.analyzeTimeoutSeconds}
                    className="mono"
                    onChange={(event) => {
                      const value = Number(event.target.value)
                      if (Number.isFinite(value)) {
                        onAiChange({
                          ...ai,
                          analyzeTimeoutSeconds: clampAiTimeout(value, ai.analyzeTimeoutSeconds),
                        })
                      }
                    }}
                  />
                </label>
              </div>
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>美化超时</span>
                <small>
                  重新排版长日志通常更慢，默认 {AI_BEAUTIFY_TIMEOUT_DEFAULT} 秒；{AI_TIMEOUT_MIN}–{AI_TIMEOUT_MAX} 秒
                </small>
              </div>
              <div className="setting-inline-value">
                <label className="mini-field">
                  <span>秒</span>
                  <input
                    type="number"
                    min={AI_TIMEOUT_MIN}
                    max={AI_TIMEOUT_MAX}
                    value={ai.beautifyTimeoutSeconds}
                    className="mono"
                    onChange={(event) => {
                      const value = Number(event.target.value)
                      if (Number.isFinite(value)) {
                        onAiChange({
                          ...ai,
                          beautifyTimeoutSeconds: clampAiTimeout(value, ai.beautifyTimeoutSeconds),
                        })
                      }
                    }}
                  />
                </label>
              </div>
            </div>
            <div className="setting-note">
              <Bot size={12} /> 需要本机已安装 DSH 并完成登录（`dsh headless "问题"` 能直接回答）。
              分析在本地进程里运行，终端内容会作为任务文本传给该命令；结果只显示在当前终端，不会自动执行任何命令。
            </div>
          </section>

          <section className="setting-group">
            <div className="setting-group-head">
              <h3>个人配置备份</h3>
              <span>导入 / 导出</span>
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>配置文件</span>
                <small>包含连接、命令、外观、终端、AI 与暂存区；不包含保存的密码</small>
              </div>
              <div className="setting-inline-value">
                <button type="button" className="btn btn-ghost tiny" onClick={onExportConfig}>
                  <Download size={12} /> 导出
                </button>
                <input
                  ref={configInputRef}
                  type="file"
                  accept="application/json,.json"
                  style={{ display: 'none' }}
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (file) onImportConfig(file)
                    if (configInputRef.current) configInputRef.current.value = ''
                  }}
                />
                <button
                  type="button"
                  className="btn btn-ghost tiny"
                  onClick={() => configInputRef.current?.click()}
                >
                  <Upload size={12} /> 导入
                </button>
              </div>
            </div>
            <div className="setting-note">
              <Sparkles size={12} /> 配置带版本号：旧版本导出的文件导入新版本时，缺失的新设置会自动使用默认值；
              已有设置不会被覆盖成演示数据。导出文件可直接留作升级前的备份。
            </div>
          </section>

          <section className="setting-group">
            <div className="setting-group-head">
              <h3>安全</h3>
              <span>空闲自动锁定</span>
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>自动锁定</span>
                <small>无操作达到所选时间后锁定工作区 · 0 = 关闭</small>
              </div>
              <div className="setting-inline-value">
                <select
                  aria-label="空闲自动锁定时间"
                  value={idleLockMinutes}
                  onChange={(event) => {
                    const next = Number(event.target.value)
                    onIdleLockMinutes(next)
                    onToast(next === 0 ? '已关闭空闲自动锁定' : `已设为空闲 ${next} 分钟自动锁定`)
                  }}
                >
                  {IDLE_LOCK_MINUTES_ALLOWED.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {minutes === 0 ? '关闭' : `${minutes} 分钟`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>立即锁定</span>
                <small>测试锁屏效果，不会断开正在运行的会话</small>
              </div>
              <div className="setting-inline-value">
                <button type="button" className="btn btn-ghost tiny" onClick={onLockNow}>
                  <Lock size={12} /> 锁定工作区
                </button>
              </div>
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>保存的密码</span>
                <small>默认不保存；连接时勾选“记住密码”才会加密保存在本机</small>
              </div>
              <div className="setting-inline-value">
                <span className="mono">{savedPasswordCount} 个</span>
                <button
                  type="button"
                  className="btn btn-ghost tiny danger-text"
                  disabled={savedPasswordCount === 0}
                  onClick={() => {
                    onClearSavedPasswords()
                  }}
                >
                  <Trash2 size={12} /> 清除
                </button>
              </div>
            </div>
            <div className="setting-note">
              <Lock size={12} /> 原版只接受 0 / 1 / 2 / 3 / 5 / 10 / 20 / 30 / 60 / 90 / 120 / 150 / 180
              分钟，其他值归一为 0；锁屏密码至少 8 位并校验大小写字母。保存的密码用本机随机密钥
              AES-GCM 加密，能防误看，但不能防本机上有权限的程序。
            </div>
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

          <section className="setting-group">
            <div className="setting-group-head">
              <h3>诊断与更新</h3>
              <span>原版默认 · 日志格式 v{diagnosticVersion}</span>
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>自动检查更新</span>
                <small>autoCheckUpdates（UiPreferences +0x75f），原版默认开启</small>
              </div>
              <div className="choice-grid two inline-choices">
                <button
                  type="button"
                  className={`choice-tile compact ${autoCheckUpdates ? 'on' : ''}`}
                  aria-pressed={autoCheckUpdates}
                  onClick={() => setAutoCheckUpdates(true)}
                >
                  开启
                </button>
                <button
                  type="button"
                  className={`choice-tile compact ${!autoCheckUpdates ? 'on' : ''}`}
                  aria-pressed={!autoCheckUpdates}
                  onClick={() => setAutoCheckUpdates(false)}
                >
                  关闭
                </button>
              </div>
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>更新通道</span>
                <small>updateChannel（UiPreferences +0x5a8），原版默认 {DEFAULT_UPDATE_CHANNEL}，其他值归一为 {DEFAULT_UPDATE_CHANNEL} · 当前 {updateChannel}</small>
              </div>
              <div className="choice-grid two inline-choices">
                {UPDATE_CHANNELS.map((channel) => (
                  <button
                    type="button"
                    key={channel}
                    data-testid={`update-channel-${channel}`}
                    className={`choice-tile compact ${updateChannel === channel ? 'on' : ''}`}
                    aria-pressed={updateChannel === channel}
                    onClick={() => onUpdateChannel(channel)}
                  >
                    {UPDATE_CHANNEL_LABELS[channel].title}
                    <small>{UPDATE_CHANNEL_LABELS[channel].note}</small>
                  </button>
                ))}
              </div>
            </div>
            <div className="setting-inline">
              <div className="setting-inline-label">
                <span>基础诊断日志</span>
                <small>basicLoggingEnabled（UiPreferences +0x75e），原版默认开启</small>
              </div>
              <div className="choice-grid two inline-choices">
                <button
                  type="button"
                  className={`choice-tile compact ${basicLogging ? 'on' : ''}`}
                  aria-pressed={basicLogging}
                  onClick={() => setBasicLogging(true)}
                >
                  开启
                </button>
                <button
                  type="button"
                  className={`choice-tile compact ${!basicLogging ? 'on' : ''}`}
                  aria-pressed={!basicLogging}
                  onClick={() => setBasicLogging(false)}
                >
                  关闭
                </button>
              </div>
            </div>
            <div className="setting-inline column">
              <div className="setting-inline-label">
                <span>分类诊断日志</span>
                <small>
                  diagnosticLogCategories（UiPreferences +0x740）· 14 个原生分类 · 默认全部关闭 · 掩码{' '}
                  <span className="mono">0x{logCategoryMask(logCategories).toString(16).padStart(4, '0')}</span>
                </small>
              </div>
              <div className="choice-grid two inline-choices">
                <button
                  type="button"
                  className="choice-tile compact"
                  onClick={() =>
                    setLogCategories(
                      Object.fromEntries(LOG_CATEGORIES.map((category) => [category, true])) as LogCategorySettings,
                    )
                  }
                >
                  全部开启
                </button>
                <button
                  type="button"
                  className="choice-tile compact"
                  onClick={() => setLogCategories(defaultLogCategories())}
                >
                  全部关闭
                </button>
              </div>
              <div className="metric-grid log-category-grid">
                {LOG_CATEGORIES.map((category) => {
                  const on = logCategories[category]
                  return (
                    <button
                      type="button"
                      key={category}
                      data-testid={`log-category-${category}`}
                      className={`metric-chip ${on ? 'on' : ''}`}
                      aria-pressed={on}
                      onClick={() =>
                        setLogCategories((current) => ({ ...current, [category]: !current[category] }))
                      }
                    >
                      <span className={`metric-dot ${on ? 'on' : ''}`} />
                      {LOG_CATEGORY_LABELS[category]}
                      <small className="mono">{category}</small>
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="setting-note">
              诊断日志默认版本存在 UiPreferences +0x76a，原版默认为 2；归一化函数
              0x19e3d90 会把 0 和 1 迁移成 2，更高版本原样保留。旧版的 14 个分类默认是
              <span className="mono"> 0x3feb</span>（除 connection、monitoring 外全开），
              <span className="mono"> migrate_categories </span>
              （0x1fb96f0）会在升级到版本 2 时把它一次性重置为全关。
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
                  <span>重连退避范围</span>
                  <b>250ms–300s · 指数 ≤ 2^{RECONNECT_BACKOFF_EXPONENT_CAP}</b>
                </div>
                <div>
                  <span>当前重连策略</span>
                  <b>
                    {reconnect.enabled
                      ? `${reconnect.maxAttempts} 次 · ${formatDelay(reconnect.initialDelayMs)} → ${formatDelay(reconnect.maxDelayMs)}`
                      : '关闭（none）'}
                  </b>
                </div>
                <div>
                  <span>空闲自动锁定</span>
                  <b>{idleLockMinutes ? `${idleLockMinutes} 分钟` : '关闭（0）'}</b>
                </div>
                <div>
                  <span>构建版本</span>
                  <b>DebugInSSH v{APP_VERSION}</b>
                </div>
                <p>
                  连接、命令历史与设置保存在这台设备的浏览器存储中；密码和私钥口令只在连接时使用，不会保存。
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
