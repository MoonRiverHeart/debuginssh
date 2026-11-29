import { useState } from 'react'
import {
  Activity,
  BookOpen,
  Check,
  Database,
  Globe2,
  History,
  Moon,
  Palette,
  Settings2,
  SlidersHorizontal,
  Sun,
  Terminal,
  Trash2,
  X,
} from 'lucide-react'
import { Toggle } from './ui'

const SEARCH_INDEX: { label: string; tab: string; hint: string }[] = [
  { label: '深色 / 浅色主题', tab: 'appearance', hint: '界面与概览' },
  { label: '主题自定义与颜色', tab: 'appearance', hint: '界面与概览' },
  { label: '概览显示内容', tab: 'appearance', hint: '界面与概览' },
  { label: '终端字号', tab: 'terminal', hint: '终端' },
  { label: '自动换行', tab: 'terminal', hint: '终端' },
  { label: '光标闪烁', tab: 'terminal', hint: '终端' },
  { label: '终端类型', tab: 'terminal', hint: '终端' },
  { label: '命令历史保留时长', tab: 'history', hint: '命令历史' },
  { label: '记录键盘输入', tab: 'history', hint: '命令历史' },
  { label: '清空命令历史', tab: 'history', hint: '命令历史' },
  { label: '默认端口与超时', tab: 'defaults', hint: '连接默认值' },
  { label: '恢复上次标签页', tab: 'defaults', hint: '连接默认值' },
  { label: '自动检查更新', tab: 'system', hint: '系统与日志' },
  { label: '诊断日志级别', tab: 'system', hint: '系统与日志' },
  { label: '语言 Language', tab: 'language', hint: '语言' },
  { label: '键盘快捷键', tab: 'language', hint: '语言' },
]

const NAV = [
  { id: 'appearance', label: '界面与概览', icon: Palette },
  { id: 'terminal', label: '终端', icon: Terminal },
  { id: 'history', label: '命令历史', icon: History },
  { id: 'defaults', label: '连接默认值', icon: Database },
  { id: 'system', label: '系统与日志', icon: Activity },
  { id: 'language', label: '语言 Language', icon: Globe2 },
]

const COLORS_DARK = [
  ['主要颜色', '--accent', '#1687E8'],
  ['次要颜色', '--accent-2', '#8BBFFF'],
  ['界面背景', '--canvas', '#151515'],
  ['界面次要背景', '--panel', '#1E1E1E'],
  ['侧栏与工具栏背景', '--sidebar', '#242424'],
  ['输入框与按钮背景', '--input', '#1A1A1A'],
  ['右键菜单背景', '--panel', '#1E2024'],
  ['控件与浮层背景', '--elevated', '#303030'],
  ['文本主要颜色', '--text', '#E7E7E7'],
  ['文本次要颜色', '--text-2', '#9B9B9B'],
  ['Tab 强调线', '--accent', '#1687E8'],
  ['成功 / 在线', '--success', '#34D399'],
]

const COLORS_LIGHT = [
  ['主要颜色', '--accent', '#0169CC'],
  ['次要颜色', '--accent-2', '#1687E8'],
  ['界面背景', '--canvas', '#F6F6F8'],
  ['界面次要背景', '--panel', '#FFFFFF'],
  ['侧栏与工具栏背景', '--sidebar', '#ECECEE'],
  ['输入框与按钮背景', '--input', '#FFFFFF'],
  ['右键菜单背景', '--panel', '#FFFFFF'],
  ['控件与浮层背景', '--elevated', '#E6E6E9'],
  ['文本主要颜色', '--text', '#1C1C1F'],
  ['文本次要颜色', '--text-2', '#66666E'],
  ['Tab 强调线', '--accent', '#0169CC'],
  ['成功 / 在线', '--success', '#059669'],
]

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
  const [tab, setTab] = useState('appearance')
  const [query, setQuery] = useState('')
  const [recordInput, setRecordInput] = useState(false)
  const [autoUpdate, setAutoUpdate] = useState(true)
  const [cursorBlink, setCursorBlink] = useState(true)
  const [wrap, setWrap] = useState(true)
  const [restore, setRestore] = useState(true)
  const [retention, setRetention] = useState('90')

  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dialog settings-dialog" role="dialog" aria-label="设置">
        <div className="dialog-header">
          <div className="dialog-logo">
            <Settings2 size={17} />
          </div>
          <div>
            <div className="dialog-title">设置</div>
            <div className="dialog-title-sub">所有设置只保存在本机</div>
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="search-field" style={{ height: 38, width: 300 }}>
              <SlidersHorizontal size={15} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="筛选设置..."
                aria-label="筛选设置"
              />
              {query ? (
                <button type="button" className="mini-btn" aria-label="清空筛选" onClick={() => setQuery('')}>
                  <X size={13} />
                </button>
              ) : null}
            </div>
            <button type="button" className="dialog-close" style={{ margin: 0 }} onClick={onClose} aria-label="关闭">
              <X size={19} />
            </button>
          </div>
        </div>

        <div className="dialog-body">
          <nav className="dialog-nav">
            {NAV.map(({ id, label, icon: Icon }) => (
              <button type="button" key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
                <Icon size={18} strokeWidth={1.7} />
                {label}
              </button>
            ))}
          </nav>

          <div className="dialog-content settings-content">
            {query.trim() ? (
              <section className="settings-section">
                <h3>搜索结果</h3>
                <div className="desc">找到 {SEARCH_INDEX.filter((item) => `${item.label} ${item.hint}`.toLowerCase().includes(query.trim().toLowerCase())).length} 项设置</div>
                <div className="simple-list">
                  {SEARCH_INDEX.filter((item) => `${item.label} ${item.hint}`.toLowerCase().includes(query.trim().toLowerCase())).map((item) => (
                    <button
                      type="button"
                      className="simple-row"
                      key={`${item.tab}-${item.label}`}
                      onClick={() => {
                        setTab(item.tab)
                        setQuery('')
                      }}
                      style={{ width: '100%', textAlign: 'left' }}
                    >
                      <span className="icon-wrap"><Settings2 size={16} /></span>
                      <span className="main">
                        <span className="title">{item.label}</span>
                        <span className="sub">{item.hint}</span>
                      </span>
                      <span style={{ color: 'var(--text-3)', fontSize: 11 }}>打开</span>
                    </button>
                  ))}
                </div>
              </section>
            ) : tab === 'appearance' ? (
              <>
                <section className="settings-section">
                  <h3>外观与主题</h3>
                  <div className="theme-cards">
                    <button type="button" className={`theme-card ${theme === 'light' ? 'on' : ''}`} onClick={() => onTheme('light')}>
                      <div className="theme-preview">
                        <div className="tp-side" />
                        <div className="tp-main">
                          <div className="tp-line" />
                          <div className="tp-line short" />
                          <div className="tp-line" style={{ width: '80%' }} />
                        </div>
                      </div>
                      亮色
                    </button>
                    <button type="button" className={`theme-card ${theme === 'dark' ? 'on' : ''}`} onClick={() => onTheme('dark')}>
                      <div className="theme-preview dark">
                        <div className="tp-side" />
                        <div className="tp-main">
                          <div className="tp-line" />
                          <div className="tp-line short" />
                          <div className="tp-line" style={{ width: '80%' }} />
                        </div>
                      </div>
                      暗色
                    </button>
                  </div>
                </section>

                <section className="settings-section">
                  <h3>主题自定义</h3>
                  <div className="desc">自定义主题会分别保存深色和浅色变体；未修改的颜色跟随所选基础主题。</div>
                  <div className="form-grid" style={{ marginBottom: 14 }}>
                    <div className="field">
                      <label>主题预设</label>
                      <select defaultValue="fileterm">
                        <option value="fileterm">DebugInSSH</option>
                        <option>Codex Dark</option>
                        <option>Catppuccin</option>
                        <option>Nord</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>自定义主题名称</label>
                      <input placeholder="例如：我的深色主题" />
                    </div>
                  </div>
                  <div className="color-grid">
                    {(theme === 'dark' ? COLORS_DARK : COLORS_LIGHT).map(([label, , value]) => (
                      <div className="color-field" key={label}>
                        <span className="color-swatch" style={{ background: value }} />
                        <div>
                          <div className="cf-label">{label}</div>
                          <div className="cf-value">{value}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="settings-section">
                  <h3>概览显示</h3>
                  <div className="settings-row">
                    <div>
                      <div className="label">在概览显示连接统计</div>
                      <div className="sub">总连接数、SSH、Telnet 与 FTP 数量</div>
                    </div>
                    <div className="right">
                      <Toggle on onChange={() => onToast('概览统计已固定显示')} label="显示连接统计" />
                    </div>
                  </div>
                  <div className="settings-row">
                    <div>
                      <div className="label">显示最近连接</div>
                      <div className="sub">在欢迎页展示最近使用过的连接</div>
                    </div>
                    <div className="right">
                      <Toggle on onChange={() => onToast('最近连接已固定显示')} label="显示最近连接" />
                    </div>
                  </div>
                </section>
              </>
            ) : null}

            {tab === 'terminal' ? (
              <>
                <section className="settings-section">
                  <h3>终端外观</h3>
                  <div className="desc">终端只影响会话视图，不会改变远端 Shell 的配置。</div>
                  <div className="settings-row">
                    <div>
                      <div className="label">终端字号</div>
                      <div className="sub">当前 {fontSize}px · 推荐 13px</div>
                    </div>
                    <div className="right">
                      <input
                        type="range"
                        min={11}
                        max={18}
                        value={fontSize}
                        onChange={(e) => onFontSize(Number(e.target.value))}
                        style={{ width: 180, accentColor: 'var(--accent)' }}
                        aria-label="终端字号"
                      />
                      <span className="mono" style={{ width: 34, color: 'var(--text-2)' }}>{fontSize}px</span>
                    </div>
                  </div>
                  <div className="settings-row">
                    <div>
                      <div className="label">自动换行</div>
                      <div className="sub">长日志行在面板内折行，避免横向滚动</div>
                    </div>
                    <div className="right">
                      <Toggle on={wrap} onChange={setWrap} label="自动换行" />
                    </div>
                  </div>
                  <div className="settings-row">
                    <div>
                      <div className="label">光标闪烁</div>
                      <div className="sub">命令输入框使用闪烁光标</div>
                    </div>
                    <div className="right">
                      <Toggle on={cursorBlink} onChange={setCursorBlink} label="光标闪烁" />
                    </div>
                  </div>
                  <div className="settings-row">
                    <div>
                      <div className="label">终端类型</div>
                      <div className="sub">新建会话默认使用 xterm-256color</div>
                    </div>
                    <div className="right">
                      <select className="select" defaultValue="xterm-256color" style={{ width: 190 }}>
                        <option>xterm-256color</option>
                        <option>xterm</option>
                        <option>vt220</option>
                      </select>
                    </div>
                  </div>
                </section>
              </>
            ) : null}

            {tab === 'history' ? (
              <>
                <section className="settings-section">
                  <h3>命令历史</h3>
                  <div className="desc">输入过的命令会自动记录，可按主机、时间与关键词检索，也能直接重新执行。</div>
                  <div className="settings-row">
                    <div>
                      <div className="label">保留时长</div>
                      <div className="sub">超期命令会自动清理，收藏的命令不受影响</div>
                    </div>
                    <div className="right">
                      <select className="select" value={retention} onChange={(e) => setRetention(e.target.value)} style={{ width: 150 }}>
                        <option value="30">30 天</option>
                        <option value="90">90 天</option>
                        <option value="180">180 天</option>
                        <option value="forever">永久保留</option>
                      </select>
                    </div>
                  </div>
                  <div className="settings-row">
                    <div>
                      <div className="label">记录键盘输入</div>
                      <div className="sub">默认关闭，避免保存密码与敏感参数</div>
                    </div>
                    <div className="right">
                      <Toggle on={recordInput} onChange={setRecordInput} label="记录键盘输入" />
                    </div>
                  </div>
                  <div className="settings-row">
                    <div>
                      <div className="label">清空全部命令历史</div>
                      <div className="sub">此操作不可撤销，收藏的命令也会被移除</div>
                    </div>
                    <div className="right">
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ height: 34, color: 'var(--danger)', borderColor: 'rgba(255,95,87,.35)' }}
                        onClick={() => {
                          onClearHistory()
                          onToast('命令历史已清空')
                        }}
                      >
                        <Trash2 size={13} /> 清空历史
                      </button>
                    </div>
                  </div>
                </section>
              </>
            ) : null}

            {tab === 'defaults' ? (
              <>
                <section className="settings-section">
                  <h3>连接默认值</h3>
                  <div className="desc">新建连接时预填的默认值，可在单个连接中覆盖。</div>
                  <div className="form-grid">
                    <div className="field">
                      <label>默认端口</label>
                      <input type="number" defaultValue={22} />
                    </div>
                    <div className="field">
                      <label>连接超时（秒）</label>
                      <input type="number" defaultValue={15} />
                    </div>
                    <div className="field">
                      <label>保活间隔（秒）</label>
                      <input type="number" defaultValue={30} />
                    </div>
                    <div className="field">
                      <label>默认远程路径</label>
                      <input defaultValue="~" />
                    </div>
                  </div>
                  <div className="settings-row" style={{ marginTop: 12 }}>
                    <div>
                      <div className="label">恢复上次打开的标签页</div>
                      <div className="sub">启动时自动恢复会话与文件传输标签</div>
                    </div>
                    <div className="right">
                      <Toggle on={restore} onChange={setRestore} label="恢复标签页" />
                    </div>
                  </div>
                </section>
              </>
            ) : null}

            {tab === 'system' ? (
              <>
                <section className="settings-section">
                  <h3>系统与日志</h3>
                  <div className="settings-row">
                    <div>
                      <div className="label">自动检查更新</div>
                      <div className="sub">启动时检查 GitHub Releases，不会自动安装</div>
                    </div>
                    <div className="right">
                      <Toggle on={autoUpdate} onChange={setAutoUpdate} label="自动检查更新" />
                    </div>
                  </div>
                  <div className="settings-row">
                    <div>
                      <div className="label">诊断日志级别</div>
                      <div className="sub">仅影响本机运行日志，不影响远端服务</div>
                    </div>
                    <div className="right">
                      <select className="select" defaultValue="INFO" style={{ width: 150 }}>
                        <option>TRACE</option>
                        <option>DEBUG</option>
                        <option>INFO</option>
                        <option>WARN</option>
                        <option>ERROR</option>
                      </select>
                    </div>
                  </div>
                  <div className="field" style={{ marginTop: 14 }}>
                    <label>会话日志目录</label>
                    <input defaultValue="~/.local/share/debuginssh/logs" className="mono" />
                  </div>
                </section>
                <section className="settings-section">
                  <h3>关于</h3>
                  <div className="form-note">
                    DebugInSSH v1.0.0 · 本地演示构建<br />
                    仅包含 SSH 连接管理、终端日志过滤、命令历史与文件传输。不会向外部发送任何数据。
                  </div>
                </section>
              </>
            ) : null}

            {tab === 'language' ? (
              <>
                <section className="settings-section">
                  <h3>语言 Language</h3>
                  <div className="desc">界面语言即时生效。技术术语与命令输出保持原文。</div>
                  <div className="theme-cards">
                    <button type="button" className="theme-card on" onClick={() => onToast('当前语言：简体中文')}>
                      <div style={{ display: 'grid', placeItems: 'center', height: 74, fontSize: 26 }}>中</div>
                      简体中文
                      <div style={{ marginTop: 4 }}><Check size={14} color="var(--accent)" /></div>
                    </button>
                    <button type="button" className="theme-card" onClick={() => onToast('English UI is not included in this demo build')}>
                      <div style={{ display: 'grid', placeItems: 'center', height: 74, fontSize: 26 }}>EN</div>
                      English
                    </button>
                  </div>
                </section>
                <section className="settings-section">
                  <h3>快捷键</h3>
                  <div className="simple-list">
                    {[
                      ['命令面板 / 过滤', 'Ctrl K'],
                      ['新建连接', 'Ctrl N'],
                      ['打开文件传输', 'Ctrl Shift F'],
                      ['新建标签页', 'Ctrl T'],
                      ['关闭当前标签页', 'Ctrl W'],
                      ['切换侧栏', 'Ctrl B'],
                    ].map(([label, key]) => (
                      <div className="simple-row" key={label} style={{ padding: '10px 4px' }}>
                        <div className="main"><div className="title">{label}</div></div>
                        <span className="kbd">{key}</span>
                      </div>
                    ))}
                  </div>
                </section>
              </>
            ) : null}
          </div>
        </div>

        <div className="dialog-footer">
          <span style={{ marginRight: 'auto', color: 'var(--text-3)', fontSize: 11.5 }}>
            <BookOpen size={12} style={{ verticalAlign: -2 }} /> 设置自动保存
          </span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>
  )
}
