import type { ReactNode } from 'react'
import {
  CaseSensitive,
  Check,
  CircleAlert,
  Info,
  Search,
  Regex,
  Asterisk,
  X,
} from 'lucide-react'
import type { ConnectionType, LogLevel } from '../types'

export function IconButton({
  children,
  label,
  onClick,
  className = '',
  active = false,
  disabled = false,
}: {
  children: ReactNode
  label: string
  onClick?: () => void
  className?: string
  active?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`icon-btn ${active ? 'on' : ''} ${className}`}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  )
}

export function SearchField({
  value,
  onChange,
  placeholder,
  shortcut,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  shortcut?: string
}) {
  return (
    <label className="search-field">
      <Search size={18} strokeWidth={1.8} />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      {value ? (
        <button type="button" className="mini-btn" aria-label="清空" onClick={() => onChange('')}>
          <X size={14} />
        </button>
      ) : shortcut ? (
        <span className="kbd">{shortcut}</span>
      ) : null}
    </label>
  )
}

export function Toggle({
  on,
  onChange,
  label,
}: {
  on: boolean
  onChange: (v: boolean) => void
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`switch ${on ? 'on' : ''}`}
      onClick={() => onChange(!on)}
    />
  )
}

export function StatusDot({ status }: { status: 'online' | 'idle' | 'offline' }) {
  return <span className={`status-dot ${status}`} />
}

export function TypeBadge({ type }: { type: ConnectionType }) {
  const cls = type === 'SSH/SFTP' ? 'ssh' : type === 'Telnet' ? 'telnet' : 'ftp'
  return (
    <span className={`type-badge ${cls}`}>
      <i className="type-dot" />
      {type === 'SSH/SFTP' ? 'SSH' : type}
    </span>
  )
}

export function EmptyState({
  icon,
  title,
  hint,
  action,
}: {
  icon: ReactNode
  title: string
  hint?: string
  action?: ReactNode
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <div style={{ color: 'var(--text-2)', fontSize: 13.5 }}>{title}</div>
      {hint ? <div style={{ fontSize: 12, color: 'var(--text-3)' }}>{hint}</div> : null}
      {action}
    </div>
  )
}

export function FilterMode({
  mode,
  onChange,
}: {
  mode: 'text' | 'glob' | 'regex'
  onChange: (m: 'text' | 'glob' | 'regex') => void
}) {
  return (
    <div className="filter-mode" role="group" aria-label="过滤模式">
      <button
        type="button"
        className={mode === 'text' ? 'on' : ''}
        onClick={() => onChange('text')}
        title="普通文本"
        aria-label="普通文本"
      >
        <CaseSensitive size={14} />
      </button>
      <button
        type="button"
        className={mode === 'glob' ? 'on' : ''}
        onClick={() => onChange('glob')}
        title="通配符 (*, ?)"
        aria-label="通配符"
      >
        <Asterisk size={14} />
      </button>
      <button
        type="button"
        className={mode === 'regex' ? 'on' : ''}
        onClick={() => onChange('regex')}
        title="正则表达式"
        aria-label="正则表达式"
      >
        <Regex size={14} />
      </button>
    </div>
  )
}

export function LevelChip({
  level,
  on,
  color,
  onClick,
}: {
  level: LogLevel | 'ALL'
  on: boolean
  color: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={`level-chip ${on ? 'on' : ''}`}
      style={{ color: on ? color : undefined }}
      onClick={onClick}
      aria-pressed={on}
    >
      {level}
    </button>
  )
}

export function Toast({ text, kind = 'info' }: { text: string; kind?: 'info' | 'error' | 'success' }) {
  const Icon = kind === 'error' ? CircleAlert : kind === 'success' ? Check : Info
  return (
    <div className="toast">
      <Icon size={15} color={kind === 'error' ? 'var(--danger)' : kind === 'success' ? 'var(--success)' : 'var(--info)'} />
      {text}
    </div>
  )
}

export function MenuCheck({ on }: { on: boolean }) {
  return <span style={{ width: 14, color: 'var(--accent-2)' }}>{on ? <Check size={14} /> : null}</span>
}
