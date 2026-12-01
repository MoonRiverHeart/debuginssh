/**
 * Safe in-place rendering for AI beautification (issue #45).
 *
 * The model is asked to return a presentational HTML fragment that wraps the
 * original lines. Raw model HTML is never inserted as-is: this module removes
 * scripts, event handlers, links and unsafe CSS, and only keeps a small set of
 * presentational tags/attributes. It also checks that every character of the
 * original text survived, so a "beautified" view can never silently rewrite
 * the log. If the check fails the caller shows the original lines instead.
 */

const ALLOWED_TAGS = new Set([
  'div',
  'span',
  'p',
  'br',
  'hr',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'del',
  'small',
  'mark',
  'code',
  'pre',
  'table',
  'thead',
  'tbody',
  'tr',
  'td',
  'th',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'details',
  'summary',
  'section',
])

const VOID_TAGS = new Set(['br', 'hr'])
const DROP_WITH_CONTENT = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'template',
  'svg',
  'math',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'link',
  'meta',
  'base',
  'title',
  'head',
])

const ALLOWED_STYLES = new Set([
  'color',
  'background',
  'background-color',
  'background-image',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-decoration',
  'text-shadow',
  'text-align',
  'letter-spacing',
  'line-height',
  'border',
  'border-color',
  'border-width',
  'border-style',
  'border-radius',
  'padding',
  'margin',
  'display',
  'gap',
  'align-items',
  'justify-content',
  'opacity',
  'transition',
  'transform',
  'box-shadow',
  'width',
  'max-width',
  'vertical-align',
  'white-space',
])

const DANGEROUS_STYLE = /url\s*\(|expression\s*\(|javascript\s*:|@import|behavior\s*:|-moz-binding|var\s*\(|<\/?/i

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => safeCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => safeCodePoint(Number.parseInt(dec, 10)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
}

function safeCodePoint(code: number): string {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return ''
  try {
    return String.fromCodePoint(code)
  } catch {
    return ''
  }
}

function sanitizeStyle(raw: string): string {
  const kept: string[] = []
  for (const declaration of raw.split(';')) {
    const colon = declaration.indexOf(':')
    if (colon < 0) continue
    const property = declaration.slice(0, colon).trim().toLowerCase()
    const value = declaration.slice(colon + 1).trim()
    if (!ALLOWED_STYLES.has(property) || !value) continue
    if (DANGEROUS_STYLE.test(value)) continue
    if (value.length > 240) continue
    kept.push(`${property}: ${value}`)
  }
  return kept.join('; ')
}

function sanitizeClass(raw: string): string {
  return raw
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => /^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/.test(token))
    .slice(0, 12)
    .join(' ')
}

function parseAttributes(raw: string): string {
  const out: string[] = []
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(raw))) {
    const name = match[1].toLowerCase()
    const value = match[3] ?? match[4] ?? match[5] ?? ''
    if (name === 'class') {
      const classes = sanitizeClass(value)
      if (classes) out.push(`class="${escapeHtml(classes)}"`)
    } else if (name === 'style') {
      const style = sanitizeStyle(value)
      if (style) out.push(`style="${escapeHtml(style)}"`)
    } else if (name === 'title') {
      if (value.length <= 200) out.push(`title="${escapeHtml(value)}"`)
    } else if (name === 'colspan' || name === 'rowspan') {
      const number = Math.round(Number(value))
      if (Number.isFinite(number) && number >= 1 && number <= 20) out.push(`${name}="${number}"`)
    }
  }
  return out.length ? ` ${out.join(' ')}` : ''
}

function skipElement(input: string, from: number, tag: string): number {
  const closer = new RegExp(`</${tag}\\s*>`, 'gi')
  closer.lastIndex = from
  const found = closer.exec(input)
  return found ? found.index + found[0].length : input.length
}

/**
 * Turn model output into a small presentational fragment. Nothing executable
 * can survive: tags outside the allowlist, every `on*` handler, `href`, `src`,
 * `id`, scripts/styles and unsafe CSS values are removed.
 */
export function sanitizeBeautifiedHtml(input: string): { html: string; text: string } {
  const source = input
    .replace(/^\s*```(?:html)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .slice(0, 240_000)
  let html = ''
  let text = ''
  let i = 0
  while (i < source.length) {
    if (source.startsWith('<!--', i)) {
      const end = source.indexOf('-->', i + 4)
      i = end < 0 ? source.length : end + 3
      continue
    }
    if (source[i] !== '<') {
      const next = source.indexOf('<', i)
      const body = source.slice(i, next < 0 ? source.length : next)
      html += escapeHtml(body)
      text += decodeEntities(body)
      i = next < 0 ? source.length : next
      continue
    }
    const tag = /^<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/.exec(
      source.slice(i),
    )
    if (!tag) {
      html += '&lt;'
      text += '<'
      i += 1
      continue
    }
    const closing = tag[1] === '/'
    const name = tag[2].toLowerCase()
    i += tag[0].length
    if (DROP_WITH_CONTENT.has(name)) {
      if (!closing) i = skipElement(source, i, name)
      continue
    }
    if (!ALLOWED_TAGS.has(name)) continue
    if (closing) {
      if (!VOID_TAGS.has(name)) html += `</${name}>`
      continue
    }
    html += `<${name}${parseAttributes(tag[3] || '')}>`
    if (VOID_TAGS.has(name)) continue
    // A self-closing presentational tag is still emitted as an empty element.
    if (/\/\s*$/.test(tag[3] || '')) html += `</${name}>`
  }
  return { html, text }
}

function normalizeText(value: string): string {
  return value.replace(/[\s\u00a0]+/g, '').toLowerCase()
}

/**
 * Validate a beautified fragment against the unit's original text. `ok` means
 * the fragment is safe and the original content is still present in order.
 */
export function validateBeautifiedHtml(
  input: string,
  original: string,
): { ok: boolean; html: string; text: string; reason: string } {
  const { html, text } = sanitizeBeautifiedHtml(input)
  if (!html.trim()) {
    return { ok: false, html: '', text, reason: 'AI 没有返回可显示的排版结果。' }
  }
  const originalText = normalizeText(original)
  const rendered = normalizeText(text)
  if (originalText && !rendered.includes(originalText)) {
    return {
      ok: false,
      html,
      text,
      reason: 'AI 改写或删减了原文，已保留原始终端输出。',
    }
  }
  return { ok: true, html, text, reason: '' }
}
