import { useMemo } from 'react'
import type { ReactNode } from 'react'

/**
 * A small, dependency-free formatter for terminal and log text.
 *
 * The original FileTerm log view is plain monospace text with a coloured level
 * column. This rebuild keeps the same information but makes the common shapes
 * readable at a glance: strings, URLs, numbers, key/value pairs, paths, IPs,
 * timestamps, HTTP methods and brackets each get a quiet semantic colour.
 *
 * The tokenizer is deliberately conservative. It never rewrites the text it is
 * given, so copying a line still yields the exact log message.
 */

export type TextMode = 'text' | 'regex'

type TokenKind =
  | 'plain'
  | 'string'
  | 'url'
  | 'time'
  | 'ip'
  | 'id'
  | 'http'
  | 'err'
  | 'bool'
  | 'path'
  | 'key'
  | 'flag'
  | 'operator'
  | 'number'
  | 'bracket'
  | 'punct'

interface Token {
  text: string
  kind: TokenKind
}

const TOKEN_PATTERN = new RegExp(
  [
    // Quoted strings, including Chinese quotation marks.
    String.raw`"(?:\\.|[^"\\])*"`,
    String.raw`'(?:\\.|[^'\\])*'`,
    String.raw`“[^”]*”`,
    String.raw`「[^」]*」`,
    // Web and object-store URLs.
    String.raw`https?:\/\/[^\s"'<>）)】]+`,
    String.raw`s3:\/\/[^\s"'<>）)】]+`,
    // ISO-ish timestamps, IP addresses and UUIDs before plain numbers.
    String.raw`\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?)?\b`,
    String.raw`\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b`,
    String.raw`\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b`,
    // HTTP methods and alarming words.
    String.raw`\b(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b`,
    String.raw`\b(?:ERROR|WARN|FATAL|CRITICAL|failed|failure|timeout|timed out|denied|refused|exception)\b`,
    String.raw`\b(?:true|false|null|nil|undefined|ok|failed|success|enabled|disabled)\b`,
    // Unix paths (`~` or `/`), then key/value keys, then CLI flags.
    String.raw`(?:~|\/)[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*`,
    String.raw`\b[A-Za-z_][\w.-]*(?=\s*[:=])`,
    String.raw`--?[A-Za-z][\w-]*`,
    String.raw`&&|\|\||[|>]`,
    // Numbers with optional units. The negative lookahead keeps it from eating
    // the first letter of an identifier such as `2fa`.
    String.raw`\b\d[\d,]*(?:\.\d+)?(?:GiB|MiB|KiB|GB|MB|KB|ms|s|m|h|d|%|B)?(?![\w])`,
    String.raw`[()[\]{}]`,
    String.raw`[:=]`,
  ].join('|'),
  'gi',
)

const TRAILING_PUNCT = /[.,;:!?]+$/

/**
 * Turn a chunk of text into typed runs. Punctuation that belongs to a sentence
 * (a full stop after a URL, for example) is split back off the run so the link
 * stays clean.
 */
export function tokenizeText(text: string): Token[] {
  if (!text) return []
  const tokens: Token[] = []
  let last = 0
  TOKEN_PATTERN.lastIndex = 0
  let match: RegExpExecArray | null

  const pushPlain = (value: string) => {
    if (!value) return
    const previous = tokens[tokens.length - 1]
    if (previous?.kind === 'plain') previous.text += value
    else tokens.push({ text: value, kind: 'plain' })
  }

  while ((match = TOKEN_PATTERN.exec(text))) {
    if (match.index > last) pushPlain(text.slice(last, match.index))
    let value = match[0]
    let kind = classify(value)
    // Keep sentence punctuation outside a URL.
    if (kind === 'url') {
      const trailing = value.match(TRAILING_PUNCT)
      if (trailing) {
        const chars = trailing[0]
        value = value.slice(0, -chars.length)
        TOKEN_PATTERN.lastIndex = match.index + value.length
        tokens.push({ text: value, kind })
        pushPlain(chars)
        last = match.index + value.length + chars.length
        continue
      }
    }
    tokens.push({ text: value, kind })
    last = match.index + match[0].length
    if (match[0].length === 0) TOKEN_PATTERN.lastIndex += 1
  }
  if (last < text.length) pushPlain(text.slice(last))
  return tokens
}

function classify(value: string): TokenKind {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'")) ||
    (value.startsWith('“') && value.endsWith('”')) ||
    (value.startsWith('「') && value.endsWith('」'))
  ) {
    return 'string'
  }
  if (/^https?:\/\//i.test(value) || /^s3:\/\//i.test(value)) return 'url'
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return 'time'
  if (/^\d{1,3}(?:\.\d{1,3}){3}/.test(value)) return 'ip'
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) return 'id'
  if (/^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/i.test(value)) return 'http'
  if (/^(?:ERROR|WARN|FATAL|CRITICAL|failed|failure|timeout|timed out|denied|refused|exception)$/i.test(value)) {
    return 'err'
  }
  if (/^(?:true|false|null|nil|undefined|ok|failed|success|enabled|disabled)$/i.test(value)) return 'bool'
  if (value.startsWith('~') || value.startsWith('/')) return 'path'
  if (/^--?[A-Za-z]/.test(value)) return 'flag'
  if (/^(?:&&|\|\||[|>])$/.test(value)) return 'operator'
  if (/^[()[\]{}]$/.test(value)) return 'bracket'
  if (/^[:=]$/.test(value)) return 'punct'
  if (/^[A-Za-z_][\w.-]*$/.test(value)) return 'key'
  return 'number'
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Split one token's text so search matches keep the existing <mark> look. */
function markMatches(text: string, query: string, mode: TextMode): ReactNode {
  if (!query) return text
  let re: RegExp
  try {
    re = mode === 'regex' ? new RegExp(query, 'gi') : new RegExp(escapeRegExp(query), 'gi')
  } catch {
    return text
  }
  const out: ReactNode[] = []
  let last = 0
  let guard = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) && guard < 200) {
    guard += 1
    if (match.index > last) out.push(text.slice(last, match.index))
    out.push(<mark key={`${match.index}-${match[0]}`}>{match[0]}</mark>)
    last = match.index + match[0].length
    if (match[0].length === 0) re.lastIndex += 1
  }
  if (out.length === 0) return text
  if (last < text.length) out.push(text.slice(last))
  return out
}

/**
 * Render formatted text. `query` and `mode` are optional: pass them when the
 * text sits behind the terminal's text/regex filter so matches stay visible.
 */
export function RichText({
  text,
  query = '',
  mode = 'text',
  className,
}: {
  text: string
  query?: string
  mode?: TextMode
  className?: string
}) {
  const tokens = useMemo(() => tokenizeText(text), [text])
  return (
    <span className={className}>
      {tokens.map((token, index) => {
        if (token.kind === 'plain') {
          const marked = markMatches(token.text, query, mode)
          return <span key={index}>{marked}</span>
        }
        if (token.kind === 'url' && /^https?:\/\//i.test(token.text)) {
          return (
            <a
              key={index}
              className="tok tok-url"
              href={token.text}
              target="_blank"
              rel="noreferrer noopener"
              title={`在新标签页打开 ${token.text}`}
              onClick={(event) => event.stopPropagation()}
            >
              {markMatches(token.text, query, mode)}
            </a>
          )
        }
        return (
          <span key={index} className={`tok tok-${token.kind}`}>
            {markMatches(token.text, query, mode)}
          </span>
        )
      })}
    </span>
  )
}

/** Convenience wrapper for command text: no search term, same token colours. */
export function CommandText({ text, className }: { text: string; className?: string }) {
  return <RichText text={text} className={className} />
}
