/**
 * Safe in-place rendering for AI beautification (issues #45, #55).
 *
 * The model is asked to return a presentational HTML fragment. Issue #55 adds
 * two things the person asked for: a full HTML document (html/body wrappers,
 * scoped CSS in <style>) and inline SVG diagrams/charts. Raw model output is
 * never inserted as-is: scripts, event handlers, links, images, external CSS
 * and unsafe styles are removed. Every character of the original text must
 * survive, so a "beautified" view can never silently rewrite the log. If the
 * check fails the caller shows the original lines instead.
 */

const HTML_TAGS = [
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
  'caption',
  'colgroup',
  'col',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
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
  'article',
  'header',
  'footer',
  'figure',
  'figcaption',
  'main',
  'nav',
  'aside',
]

/** Inline SVG shapes and paint servers. Text inside them stays selectable. */
const SVG_TAGS = [
  'svg',
  'g',
  'defs',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'title',
  'desc',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
  'mask',
  'pattern',
  'marker',
  'symbol',
]

const ALLOWED_TAGS = new Set([...HTML_TAGS, ...SVG_TAGS.map((tag) => tag.toLowerCase())])
const TRANSPARENT_TAGS = new Set(['html', 'body', 'head'])
const VOID_TAGS = new Set(['br', 'hr', 'col'])
const DROP_WITH_CONTENT = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'template',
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
  'canvas',
  'video',
  'audio',
  'source',
  'track',
  'noscript',
  'foreignobject',
  'image',
  'use',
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
  'text-transform',
  'letter-spacing',
  'line-height',
  'border',
  'border-color',
  'border-width',
  'border-style',
  'border-radius',
  'border-collapse',
  'border-spacing',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'padding',
  'margin',
  'display',
  'gap',
  'row-gap',
  'column-gap',
  'flex',
  'flex-direction',
  'flex-wrap',
  'align-items',
  'align-content',
  'justify-content',
  'justify-items',
  'opacity',
  'transition',
  'transform',
  'box-shadow',
  'width',
  'min-width',
  'max-width',
  'height',
  'min-height',
  'max-height',
  'vertical-align',
  'white-space',
  'word-break',
  'overflow-wrap',
  'grid-template-columns',
  'grid-template-rows',
  'list-style',
  'fill',
  'stroke',
  'stroke-width',
])

const DANGEROUS_STYLE =
  /url\s*\(|expression\s*\(|javascript\s*:|@import|behavior\s*:|-moz-binding|var\s*\(|position\s*:|content\s*:|<\/?/i

/* Attachment to the beautified box only: a model stylesheet can never reach
   the rest of the app. */
const CSS_SCOPE = '.beautified-html'

const SVG_LENGTH_ATTRS = new Set([
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'dx',
  'dy',
  'width',
  'height',
  'font-size',
  'stroke-width',
  'stroke-dashoffset',
])
const SVG_OPACITY_ATTRS = new Set(['opacity', 'fill-opacity', 'stroke-opacity', 'stop-opacity'])
const SVG_URL_ATTRS = new Set(['clip-path', 'mask', 'fill', 'stroke'])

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
    if (property === 'display' && /^none$/i.test(value)) continue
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

/** Drop at-rules (@media/@keyframes/@import) with their whole block. */
function stripAtRules(css: string): string {
  let out = ''
  let index = 0
  while (index < css.length) {
    if (css[index] !== '@') {
      out += css[index]
      index += 1
      continue
    }
    let depth = 0
    let cursor = index
    while (cursor < css.length) {
      const char = css[cursor]
      if (char === '{') depth += 1
      else if (char === '}') {
        depth -= 1
        if (depth === 0) {
          cursor += 1
          break
        }
      } else if (char === ';' && depth === 0) {
        cursor += 1
        break
      }
      cursor += 1
    }
    index = cursor
  }
  return out
}

/**
 * Sanitise a model's <style> block and prefix every selector with the
 * beautified box, so it cannot restyle the application or the page.
 */
export function sanitizeScopedCss(raw: string): string {
  const source = stripAtRules(raw.replace(/\/\*[\s\S]*?\*\//g, '')).slice(0, 120_000)
  if (!source.trim()) return ''
  if (/expression\s*\(|javascript\s*:|-moz-binding|behavior\s*:|@import/i.test(source)) return ''
  const kept: string[] = []
  const rule = /([^{}]+)\{([^{}]*)\}/g
  let match: RegExpExecArray | null
  while ((match = rule.exec(source))) {
    const selectorRaw = match[1].trim()
    const declarations = sanitizeStyle(match[2])
    if (!selectorRaw || !declarations) continue
    if (selectorRaw.includes('@') || /[<>\\]/.test(selectorRaw)) continue
    const selectors = selectorRaw
      .split(',')
      .map((selector) => selector.trim())
      .filter(Boolean)
      .map((selector) => {
        /* Never turn a page-level rule into the box itself: a model must not
           be able to hide the whole beautified result. */
        if (/^(html|body|:root)(?![a-zA-Z0-9_-])/i.test(selector)) return ''
        return `${CSS_SCOPE} ${selector}`
      })
      .filter(Boolean)
    if (selectors.length) kept.push(`${selectors.join(', ')} { ${declarations}; }`)
    if (kept.join('\n').length > 60_000) break
  }
  return kept.join('\n')
}

function safeSvgId(value: string): string | null {
  return /^[A-Za-z][a-zA-Z0-9_-]{0,40}$/.test(value) ? `bh-${value}` : null
}

function svgPaint(value: string): string | null {
  if (/[<>"'`]/.test(value)) return null
  const localUrl = /^url\(#([A-Za-z][a-zA-Z0-9_-]{0,40})\)$/.exec(value.trim())
  if (localUrl) return `url(#bh-${localUrl[1]})`
  if (/^(none|currentColor|transparent|inherit)$/i.test(value)) return value
  if (/^#[0-9a-fA-F]{3,8}$/.test(value)) return value
  if (/^(rgb|rgba|hsl|hsla)\([\d\s.,%/+-]+\)$/i.test(value)) return value
  if (/^[a-zA-Z]{2,24}$/.test(value)) return value
  return null
}

function sanitizeSvgAttribute(name: string, raw: string): string | null {
  const value = raw.trim()
  if (!value || value.length > 500) return null
  if (/[<>]/.test(value) || /[\u0000-\u001f]/.test(value)) return null
  if (name === 'id') return safeSvgId(value)
  if (name === 'class') {
    const classes = sanitizeClass(value)
    return classes || null
  }
  if (name === 'style') {
    const style = sanitizeStyle(value)
    return style || null
  }
  if (name === 'viewBox') {
    return /^-?\d+(?:\.\d+)?(?:\s+-?\d+(?:\.\d+)?){3}$/.test(value) ? value : null
  }
  if (SVG_URL_ATTRS.has(name) || name === 'stop-color' || name === 'flood-color') {
    return svgPaint(value)
  }
  if (SVG_OPACITY_ATTRS.has(name)) {
    return /^(?:0|1|0?\.\d+|100%|\d{1,3}%)$/.test(value) ? value : null
  }
  if (name === 'offset') {
    return /^(?:0|1|0?\.\d+|100%|\d{1,3}%)$/.test(value) ? value : null
  }
  if (SVG_LENGTH_ATTRS.has(name)) {
    return /^-?\d+(?:\.\d+)?(?:px|%|em|rem|pt)?$/.test(value) ? value : null
  }
  if (name === 'd') return /^[\sMmLlHhVvCcSsQqTtAaZz0-9.,+-]+$/.test(value) ? value : null
  if (name === 'points') return /^[\s0-9.,+-]+$/.test(value) ? value : null
  if (name === 'transform' || name === 'gradientTransform' || name === 'patternTransform') {
    return /^[a-zA-Z0-9\s(),.#+-]+$/.test(value) ? value : null
  }
  if (name === 'preserveAspectRatio') {
    return /^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?:\s+(?:meet|slice))?)$/.test(value)
      ? value
      : null
  }
  if (name === 'gradientUnits' || name === 'patternUnits' || name === 'clipPathUnits' || name === 'maskUnits') {
    return /^(?:userSpaceOnUse|objectBoundingBox)$/.test(value) ? value : null
  }
  if (name === 'stroke-linecap') return /^(?:butt|round|square)$/.test(value) ? value : null
  if (name === 'stroke-linejoin') return /^(?:miter|round|bevel|arcs)$/.test(value) ? value : null
  if (name === 'text-anchor') return /^(?:start|middle|end)$/.test(value) ? value : null
  if (name === 'dominant-baseline') {
    return /^(?:auto|middle|central|hanging|text-top|text-bottom|alphabetic|ideographic)$/.test(value)
      ? value
      : null
  }
  if (name === 'font-family') return /^[A-Za-z0-9 ,'"-]{1,80}$/.test(value) ? value : null
  if (name === 'font-weight') return /^(?:normal|bold|[1-9]00)$/.test(value) ? value : null
  if (name === 'stroke-dasharray') return /^[\d\s.,]+$/.test(value) ? value : null
  if (name === 'role') return /^[a-zA-Z-]{1,20}$/.test(value) ? value : null
  if (name === 'aria-label') return value.length <= 200 ? value : null
  if (name === 'focusable') return /^(?:true|false)$/.test(value) ? value : null
  return null
}

function parseAttributes(raw: string, inSvg: boolean): string {
  const out: string[] = []
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(raw))) {
    const originalName = match[1]
    const name = originalName.toLowerCase()
    const value = match[3] ?? match[4] ?? match[5] ?? ''
    if (inSvg) {
      const safe = sanitizeSvgAttribute(originalName, value)
      if (safe !== null) out.push(`${originalName}="${escapeHtml(safe)}"`)
      continue
    }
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
 * `id`, scripts and unsafe CSS values are removed. SVG ids are prefixed so a
 * diagram cannot collide with the app.
 */
export function sanitizeBeautifiedHtml(input: string): { html: string; text: string } {
  const source = input
    .replace(/^\s*```(?:html)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .slice(0, 240_000)
  const lower = source.toLowerCase()
  let html = ''
  let text = ''
  let svgDepth = 0
  let i = 0
  while (i < source.length) {
    if (source.startsWith('<!--', i)) {
      const end = source.indexOf('-->', i + 4)
      i = end < 0 ? source.length : end + 3
      continue
    }
    if (source.startsWith('<!', i) || source.startsWith('<?', i)) {
      /* <!DOCTYPE html> and <?xml …?> are document declarations, not content. */
      const end = source.indexOf('>', i + 2)
      i = end < 0 ? source.length : end + 1
      continue
    }
    if (source[i] !== '<') {
      const next = source.indexOf('<', i)
      const body = source.slice(i, next < 0 ? source.length : next)
      /* Decode the model's entities once, then escape for the output: doing
         it the other way round showed a literal &#x27; in the log. */
      const decoded = decodeEntities(body)
      html += escapeHtml(decoded)
      text += decoded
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

    /* A model style sheet is kept, but scoped to .beautified-html (#55). */
    if (name === 'style') {
      const close = lower.indexOf('</style', i)
      const end = close < 0 ? source.length : close
      const styleText = source.slice(i, end)
      const nextGt = close < 0 ? -1 : source.indexOf('>', close)
      i = nextGt < 0 ? source.length : nextGt + 1
      if (!closing) {
        const css = sanitizeScopedCss(styleText)
        if (css) html += `<style>${css}</style>`
      }
      continue
    }

    if (DROP_WITH_CONTENT.has(name)) {
      if (!closing) i = skipElement(source, i, name)
      continue
    }
    if (TRANSPARENT_TAGS.has(name)) continue
    if (!ALLOWED_TAGS.has(name)) continue

    const inSvg = svgDepth > 0 || name === 'svg'
    if (name === 'svg') svgDepth = closing ? Math.max(0, svgDepth - 1) : svgDepth + 1

    if (closing) {
      if (!VOID_TAGS.has(name)) html += `</${name}>`
      continue
    }
    html += `<${name}${parseAttributes(tag[3] || '', inSvg)}>`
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
