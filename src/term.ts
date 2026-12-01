/**
 * Terminal output → readable log text.
 *
 * A PTY shell does not print a stream of lines: it paints a screen. zsh
 * (oh-my-zsh) redraws its prompt with carriage returns, erases the old line
 * with `ESC[K`, backspaces over typed characters, and wraps the whole thing in
 * colour and title escapes. PowerShell/oh-my-pwsh does the same with SGR runs.
 *
 * Splitting on `\n` and deleting `\r` turns one redraw into
 * `%      ➜  ~ llslls`. This module keeps a small line buffer instead: a
 * carriage return moves the cursor to column 0, a backspace moves it back one
 * cell, and the erase/cursor CSI sequences are applied to the cells, so the
 * final text is what the screen actually showed. Colour and title sequences are
 * dropped, and a sequence split across two chunks is kept as `pending` instead
 * of leaking its parameters into the log.
 */

export interface RenderedChunk {
  /** Text that can be shown now. */
  text: string
  /** An unfinished escape sequence at the end of the input ('' when none). */
  pending: string
}

const MAX_CELLS = 8000

function isWide(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    code === 0x2329 ||
    code === 0x232a ||
    (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe10 && code <= 0xfe19) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1f64f) ||
    (code >= 0x1f900 && code <= 0x1f9ff) ||
    (code >= 0x20000 && code <= 0x3fffd)
  )
}

/** Terminal cells occupied by a string (CJK wide = 2, combining = 0). */
export function displayWidth(text: string): number {
  let width = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (isCombining(code)) continue
    width += isWide(code) ? 2 : 1
  }
  return width
}

function isCombining(code: number): boolean {
  return (
    (code >= 0x0300 && code <= 0x036f) ||
    (code >= 0x1ab0 && code <= 0x1aff) ||
    (code >= 0x1dc0 && code <= 0x1dff) ||
    (code >= 0x20d0 && code <= 0x20ff) ||
    (code >= 0xfe20 && code <= 0xfe2f) ||
    (code >= 0xfe00 && code <= 0xfe0f) // variation selectors
  )
}

class LineBuffer {
  cells: string[] = []
  col = 0

  private ensure(index: number) {
    while (this.cells.length <= index) this.cells.push(' ')
  }

  private clearWideAt(index: number) {
    if (this.cells[index] === '') {
      // Overwriting the second half of a wide character removes the first half.
      if (index > 0) this.cells[index - 1] = ' '
      this.cells[index] = ' '
    } else if (this.cells[index + 1] === '') {
      this.cells[index + 1] = ' '
    }
  }

  write(char: string) {
    const code = char.codePointAt(0) ?? 0
    if (isCombining(code)) {
      const target = Math.max(0, this.col - 1)
      this.cells[target] = (this.cells[target] ?? '') + char
      return
    }
    if (this.col >= MAX_CELLS) {
      this.cells.splice(0, 1000)
      this.col -= 1000
    }
    this.ensure(this.col)
    this.clearWideAt(this.col)
    this.cells[this.col] = char
    if (isWide(code)) {
      this.ensure(this.col + 1)
      this.cells[this.col + 1] = ''
      this.col += 2
    } else {
      this.col += 1
    }
  }

  tab() {
    const next = (Math.floor(this.col / 8) + 1) * 8
    this.ensure(next - 1)
    for (let i = this.col; i < next; i += 1) this.cells[i] = ' '
    this.col = next
  }

  eraseLine(mode: number) {
    if (mode === 0) {
      this.cells.length = Math.min(this.cells.length, this.col)
    } else if (mode === 1) {
      for (let i = 0; i <= this.col && i < this.cells.length; i += 1) this.cells[i] = ' '
    } else {
      this.cells = []
      this.col = 0
    }
  }

  deleteCells(count: number) {
    if (this.col < this.cells.length) this.cells.splice(this.col, count)
  }

  insertCells(count: number) {
    this.ensure(this.col)
    this.cells.splice(this.col, 0, ...Array<string>(count).fill(' '))
  }

  eraseCells(count: number) {
    for (let i = this.col; i < this.col + count && i < this.cells.length; i += 1) {
      this.cells[i] = ' '
    }
  }

  toString(): string {
    let text = this.cells.join('')
    // Wide characters are stored with a '' continuation cell; joining already
    // folded them. Trailing padding is not part of the log line.
    text = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    return text.replace(/[ \t]+$/, '')
  }
}

interface CsiAction {
  final: string
  params: number[]
}

function applyCsi(buffer: LineBuffer, action: CsiAction) {
  const { final, params } = action
  const first = params[0]
  const count = (fallback: number) => (Number.isFinite(first) && first > 0 ? first : fallback)
  switch (final) {
    case 'K':
      buffer.eraseLine(Number.isFinite(first) ? first : 0)
      break
    case 'J':
      if (first === 2 || first === 3) buffer.eraseLine(2)
      else if (first === 0) buffer.cells.length = Math.min(buffer.cells.length, buffer.col)
      break
    case 'C':
      buffer.col = Math.min(MAX_CELLS, buffer.col + count(1))
      break
    case 'D':
      buffer.col = Math.max(0, buffer.col - count(1))
      break
    case 'G':
    case '`':
      buffer.col = Math.max(0, count(1) - 1)
      break
    case 'H':
    case 'f': {
      // Column only: a single log line has no rows to move between.
      const column = params.length > 1 ? params[1] : params[0]
      buffer.col = Math.max(0, (Number.isFinite(column) && column > 0 ? column : 1) - 1)
      break
    }
    case 'P':
      buffer.deleteCells(count(1))
      break
    case '@':
      buffer.insertCells(count(1))
      break
    case 'X':
      buffer.eraseCells(count(1))
      break
    default:
      // SGR (m), modes (h/l), cursor up/down (A/B), scroll (S/T), device
      // queries, and everything else do not change the visible log text.
      break
  }
}

function parseParams(raw: string): number[] {
  const cleaned = raw.replace(/^[?>!]+/, '')
  if (!cleaned) return []
  return cleaned.split(';').map((part) => {
    const value = Number.parseInt(part.split(':')[0], 10)
    return Number.isFinite(value) ? value : Number.NaN
  })
}

/**
 * Render one chunk of PTY output to its visible text.
 * `pending` is a trailing escape sequence that has not arrived in full yet.
 */
export function renderTerminalChunk(raw: string): RenderedChunk {
  const buffer = new LineBuffer()
  const input = raw ?? ''
  let i = 0
  while (i < input.length) {
    const code = input.charCodeAt(i)

    if (code === 0x1b) {
      const rest = input.slice(i)
      // CSI: ESC [ params intermediates final
      const csi = /^\u001b\[([0-9:;<=>?]*)([ -/]*)([@-~])/.exec(rest)
      if (csi) {
        applyCsi(buffer, { final: csi[3], params: parseParams(csi[1]) })
        i += csi[0].length
        continue
      }
      // An escape cut at a chunk boundary: hold the parameters back instead of
      // printing `[38;2;` into the log.
      if (/^\u001b\[([0-9:;<=>?]*)([ -/]*)$/.test(rest)) {
        return { text: buffer.toString(), pending: rest }
      }
      // OSC: ESC ] ... BEL or ST
      if (rest.startsWith('\u001b]')) {
        const bell = rest.indexOf('\u0007', 2)
        const st = rest.indexOf('\u001b\\', 2)
        const end = bell >= 0 && (st < 0 || bell < st) ? bell + 1 : st >= 0 ? st + 2 : -1
        if (end < 0) {
          // A title longer than this is not worth holding the whole log for.
          return { text: buffer.toString(), pending: rest.length > 4096 ? '' : rest }
        }
        i += end
        continue
      }
      // DCS/SOS/PM/APC: ESC P/X/^/_ ... ST
      if (/^\u001b[PX^_]/.test(rest)) {
        const st = rest.indexOf('\u001b\\', 2)
        if (st < 0) {
          return { text: buffer.toString(), pending: rest.length > 4096 ? '' : rest }
        }
        i += st + 2
        continue
      }
      // Character-set designation: ESC ( B, ESC ) 0 …
      if (/^\u001b[()*+\-./]/.test(rest)) {
        if (rest.length < 3) return { text: buffer.toString(), pending: rest }
        i += 3
        continue
      }
      // Two-byte escape (ESC 7, ESC 8, ESC =, ESC >, ESC M …).
      if (rest.length >= 2) {
        i += 2
        continue
      }
      return { text: buffer.toString(), pending: rest }
    }

    if (code === 0x0d) {
      buffer.col = 0
      i += 1
      continue
    }
    if (code === 0x0a) {
      // Callers split on newlines; a stray one is a space, never a control code.
      buffer.write(' ')
      i += 1
      continue
    }
    if (code === 0x08) {
      buffer.col = Math.max(0, buffer.col - 1)
      i += 1
      continue
    }
    if (code === 0x09) {
      buffer.tab()
      i += 1
      continue
    }
    if (code < 0x20 || code === 0x7f) {
      i += 1
      continue
    }

    const char = String.fromCodePoint(input.codePointAt(i) ?? code)
    buffer.write(char)
    i += char.length
  }
  return { text: buffer.toString(), pending: '' }
}

/** Visible text for a complete log line; unfinished escapes are dropped. */
export function renderTerminalLine(raw: string): string {
  return renderTerminalChunk(raw).text
}

/* ── Full-screen programs (issue #36) ─────────────────────────────────────
 *
 * The log view is line-oriented, but top/less/vi paint a screen: they move the
 * cursor with CSI H/A/B, erase rows with CSI J/K and then overwrite the same
 * cells. Appending every row would show one copy of top per refresh. This
 * small screen model replays those edits so the unit can show one live screen.
 */
const SCREEN_ADDRESSING = /\u001b\[[0-9;]*[Hf]|\u001b\[\?(?:1049|1047|47)[hl]/

/** True when this output paints by moving the cursor rather than appending. */
export function hasScreenAddressing(text: string): boolean {
  return SCREEN_ADDRESSING.test(text)
}

const ALT_SCREEN = /\u001b\[\?(?:1049|1047|47)[hl]/
const KNOWN_SCREEN =
  /(^|[\s|;&])(top|htop|atop|less|more|vi|vim|nvim|nano|pico|watch|man|mc|tmux|screen|emacs)(\s|$)/

/**
 * Decide whether a unit really painted a full-screen program (#36/#48).
 * Alt-screen is conclusive. A lone CSI H is not: `clear`, shell prompt redraws
 * and some Windows shells use it, and replaying those would hide normal output.
 * Otherwise the command must be a known screen program and a clear-screen frame
 * must be present.
 */
export function looksLikeFullScreen(command: string, ansiLines: readonly string[]): boolean {
  if (!ansiLines.some((line) => hasScreenAddressing(line))) return false
  if (ansiLines.some((line) => ALT_SCREEN.test(line))) return true
  const clears = ansiLines.reduce((count, line) => count + (line.includes('\u001b[2J') ? 1 : 0), 0)
  return KNOWN_SCREEN.test(command) && clears >= 1
}

/** One terminal screen, replayable from a stream of complete rows. */
export class TerminalScreen {
  private width: number
  private height: number
  private cells: string[][]
  private row = 0
  private col = 0
  private saved = { row: 0, col: 0 }

  constructor(width = 120, height = 32) {
    this.width = Math.max(20, Math.min(400, width))
    this.height = Math.max(6, Math.min(200, height))
    this.cells = Array.from({ length: this.height }, () => [] as string[])
  }

  private blank(): string[] {
    return []
  }

  private line() {
    if (this.row < 0) this.row = 0
    if (this.row >= this.height) this.scrollUp(this.row - this.height + 1)
    while (this.cells.length < this.height) this.cells.push(this.blank())
    return this.cells[this.row]
  }

  private scrollUp(count: number) {
    const n = Math.max(1, Math.min(this.height, count))
    this.cells.splice(0, n)
    while (this.cells.length < this.height) this.cells.push(this.blank())
    this.row = this.height - 1
  }

  private scrollDown(count: number) {
    const n = Math.max(1, Math.min(this.height, count))
    this.cells.splice(this.height - n, n)
    for (let i = 0; i < n; i += 1) this.cells.unshift(this.blank())
    this.row = 0
  }

  private lineFeed() {
    this.row += 1
    if (this.row >= this.height) this.scrollUp(1)
  }

  private writeChar(char: string) {
    const code = char.codePointAt(0) ?? 0
    if (isCombining(code)) {
      const line = this.line()
      const target = Math.max(0, this.col - 1)
      while (line.length <= target) line.push(' ')
      line[target] = (line[target] ?? '') + char
      return
    }
    if (this.col >= this.width) {
      this.col = 0
      this.lineFeed()
    }
    const line = this.line()
    while (line.length <= this.col) line.push(' ')
    // Overwriting half of a wide character clears the other half.
    if (line[this.col] === '' && this.col > 0) line[this.col - 1] = ' '
    if (line[this.col] !== '' && line[this.col + 1] === '') line[this.col + 1] = ' '
    line[this.col] = char
    if (isWide(code)) {
      while (line.length <= this.col + 1) line.push(' ')
      line[this.col + 1] = ''
      this.col += 2
    } else {
      this.col += 1
    }
  }

  private eraseLine(mode: number) {
    const line = this.line()
    if (mode === 0) {
      line.length = Math.min(line.length, this.col)
    } else if (mode === 1) {
      for (let i = 0; i <= this.col && i < line.length; i += 1) line[i] = ' '
    } else {
      line.length = 0
      this.col = 0
    }
  }

  private eraseDisplay(mode: number) {
    if (mode === 2 || mode === 3) {
      for (let r = 0; r < this.height; r += 1) this.cells[r] = []
      this.row = 0
      this.col = 0
      return
    }
    if (mode === 0) {
      const line = this.line()
      line.length = Math.min(line.length, this.col)
      for (let r = this.row + 1; r < this.height; r += 1) this.cells[r] = []
    } else if (mode === 1) {
      for (let r = 0; r < this.row; r += 1) this.cells[r] = []
      this.eraseLine(1)
    }
  }

  private applyCsi(rawParams: string, final: string) {
    const params = parseParams(rawParams)
    const first = params[0]
    const count = (fallback: number) => (Number.isFinite(first) && first > 0 ? first : fallback)
    switch (final) {
      case 'H':
      case 'f': {
        const row = (Number.isFinite(first) && first > 0 ? first : 1) - 1
        const column = params.length > 1 ? params[1] : 1
        this.row = Math.max(0, Math.min(this.height - 1, row))
        this.col = Math.max(0, Math.min(this.width - 1, (Number.isFinite(column) && column > 0 ? column : 1) - 1))
        break
      }
      case 'A':
        this.row = Math.max(0, this.row - count(1))
        break
      case 'B':
        this.row = Math.min(this.height - 1, this.row + count(1))
        break
      case 'C':
        this.col = Math.min(this.width - 1, this.col + count(1))
        break
      case 'D':
        this.col = Math.max(0, this.col - count(1))
        break
      case 'E':
        this.row = Math.min(this.height - 1, this.row + count(1))
        this.col = 0
        break
      case 'F':
        this.row = Math.max(0, this.row - count(1))
        this.col = 0
        break
      case 'G':
      case '`':
        this.col = Math.max(0, Math.min(this.width - 1, count(1) - 1))
        break
      case 'd':
        this.row = Math.max(0, Math.min(this.height - 1, count(1) - 1))
        break
      case 'K':
        this.eraseLine(Number.isFinite(first) ? first : 0)
        break
      case 'J':
        this.eraseDisplay(Number.isFinite(first) ? first : 0)
        break
      case 'P': {
        const line = this.line()
        if (this.col < line.length) line.splice(this.col, count(1))
        break
      }
      case '@': {
        const line = this.line()
        while (line.length < this.col) line.push(' ')
        line.splice(this.col, 0, ...Array<string>(count(1)).fill(' '))
        break
      }
      case 'X': {
        const line = this.line()
        for (let i = this.col; i < this.col + count(1) && i < line.length; i += 1) line[i] = ' '
        break
      }
      case 'S':
        this.scrollUp(count(1))
        break
      case 'T':
        this.scrollDown(count(1))
        break
      default:
        break
    }
  }

  /** Feed one complete output row; the row's trailing newline is implied. */
  feedLine(input: string) {
    this.feedText(input)
    this.lineFeed()
    this.col = 0
  }

  /** Feed text without a trailing newline (the live tail). */
  feedTail(input: string) {
    this.feedText(input)
  }

  private feedText(input: string) {
    let i = 0
    while (i < input.length) {
      const code = input.charCodeAt(i)
      if (code === 0x1b) {
        const rest = input.slice(i)
        const csi = /^\u001b\[([0-9:;<=>?]*)([ -/]*)([@-~])/.exec(rest)
        if (csi) {
          const params = csi[1]
          if (params.startsWith('?')) {
            // Alternate-screen switches clear the visible screen.
            if (/^\?(?:1049|1047|47)[hl]$/.test(`${params}${csi[3]}`)) {
              for (let r = 0; r < this.height; r += 1) this.cells[r] = []
              this.row = 0
              this.col = 0
            }
          } else {
            this.applyCsi(params, csi[3])
          }
          i += csi[0].length
          continue
        }
        if (/^\u001b\[([0-9:;<=>?]*)([ -/]*)$/.test(rest)) return
        if (rest.startsWith('\u001b]')) {
          const bell = rest.indexOf('\u0007', 2)
          const st = rest.indexOf('\u001b\\', 2)
          const end = bell >= 0 && (st < 0 || bell < st) ? bell + 1 : st >= 0 ? st + 2 : -1
          if (end < 0) return
          i += end
          continue
        }
        if (/^\u001b[PX^_]/.test(rest)) {
          const st = rest.indexOf('\u001b\\', 2)
          if (st < 0) return
          i += st + 2
          continue
        }
        if (/^\u001b[()*+\-./]/.test(rest)) {
          if (rest.length < 3) return
          i += 3
          continue
        }
        if (rest.length >= 2) {
          // ESC 7 / ESC 8 save and restore the cursor.
          if (rest[1] === '7') this.saved = { row: this.row, col: this.col }
          else if (rest[1] === '8') {
            this.row = Math.min(this.height - 1, this.saved.row)
            this.col = Math.min(this.width - 1, this.saved.col)
          }
          i += 2
          continue
        }
        return
      }
      if (code === 0x0d) {
        this.col = 0
        i += 1
        continue
      }
      if (code === 0x0a) {
        this.lineFeed()
        this.col = 0
        i += 1
        continue
      }
      if (code === 0x08) {
        this.col = Math.max(0, this.col - 1)
        i += 1
        continue
      }
      if (code === 0x09) {
        const next = (Math.floor(this.col / 8) + 1) * 8
        while (this.col < next && this.col < this.width) this.writeChar(' ')
        i += 1
        continue
      }
      if (code < 0x20 || code === 0x7f) {
        i += 1
        continue
      }
      const char = String.fromCodePoint(input.codePointAt(i) ?? code)
      this.writeChar(char)
      i += char.length
    }
  }

  /** The visible rows, trailing spaces and empty rows removed. */
  snapshot(): string {
    const rows = this.cells.map((cells) => cells.join('').replace(/[ \t]+$/, ''))
    while (rows.length && rows[rows.length - 1] === '') rows.pop()
    return rows.join('\n')
  }

  /** The screen with the live tail painted, without committing the tail. */
  render(tail = ''): string {
    if (!tail) return this.snapshot()
    const copy = new TerminalScreen(this.width, this.height)
    copy.cells = this.cells.map((line) => [...line])
    copy.row = this.row
    copy.col = this.col
    copy.saved = { ...this.saved }
    copy.feedTail(tail)
    return copy.snapshot()
  }
}

/* ── Shell-escaped file names (issue #37) ─────────────────────────────────
 *
 * GNU ls prints non-ASCII names as shell escapes when it cannot tell that the
 * output is a UTF-8 terminal: 文档 becomes $'\346\226\207\346\241\243'. The
 * command really produced that text, so the display turns the quoted run back
 * into the name a person can read.
 */
export function decodeShellEscapes(text: string): string {
  if (!text.includes("$'")) return text
  return text.replace(/(?:'(?:[^']*)'|\$'(?:[^'\\]|\\.)*')+/g, (run) => {
    if (!run.includes("$'")) return run
    const bytes: number[] = []
    const encoder = new TextEncoder()
    let i = 0
    while (i < run.length) {
      if (run.startsWith("$'", i)) {
        const end = findQuoteEnd(run, i + 2)
        if (end < 0) return run
        const parsed = decodeAnsiC(run.slice(i + 2, end), encoder)
        if (!parsed) return run
        bytes.push(...parsed)
        i = end + 1
        continue
      }
      if (run[i] === "'") {
        const end = run.indexOf("'", i + 1)
        if (end < 0) return run
        bytes.push(...encoder.encode(run.slice(i + 1, end)))
        i = end + 1
        continue
      }
      return run
    }
    try {
      const decoded = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes))
      /* The surrounding `ls` columns were padded for the escaped spelling, so
         keep the same number of cells after decoding (#47). */
      const padding = Math.max(0, run.length - displayWidth(decoded))
      return padding ? decoded + ' '.repeat(padding) : decoded
    } catch {
      return run
    }
  })
}

function findQuoteEnd(text: string, from: number): number {
  let i = from
  while (i < text.length) {
    if (text[i] === '\\') {
      i += 2
      continue
    }
    if (text[i] === "'") return i
    i += 1
  }
  return -1
}

function decodeAnsiC(body: string, encoder: TextEncoder): number[] | null {
  const bytes: number[] = []
  let i = 0
  while (i < body.length) {
    const char = body[i]
    if (char !== '\\') {
      bytes.push(...encoder.encode(char))
      i += 1
      continue
    }
    const next = body[i + 1]
    if (next === undefined) return null
    if (/[0-7]/.test(next)) {
      const match = /^[0-7]{1,3}/.exec(body.slice(i + 1))
      if (!match) return null
      bytes.push(Number.parseInt(match[0], 8) & 0xff)
      i += 1 + match[0].length
      continue
    }
    if (next === 'x') {
      const match = /^[0-9a-fA-F]{1,2}/.exec(body.slice(i + 2))
      if (!match) return null
      bytes.push(Number.parseInt(match[0], 16))
      i += 2 + match[0].length
      continue
    }
    if (next === 'u' || next === 'U') {
      const length = next === 'u' ? 4 : 8
      const match = new RegExp(`^[0-9a-fA-F]{1,${length}}`).exec(body.slice(i + 2))
      if (!match) return null
      bytes.push(...encoder.encode(String.fromCodePoint(Number.parseInt(match[0], 16))))
      i += 2 + match[0].length
      continue
    }
    const simple: Record<string, string> = {
      n: '\n',
      t: '\t',
      r: '\r',
      a: '\u0007',
      b: '\b',
      f: '\f',
      v: '\v',
      '\\': '\\',
      "'": "'",
      '"': '"',
      '?': '?',
    }
    if (next in simple) {
      bytes.push(...encoder.encode(simple[next]))
      i += 2
      continue
    }
    bytes.push(...encoder.encode(next))
    i += 2
  }
  return bytes
}

/**
 * Windows' extended-length paths (`\\?\C:\Users\…`, `\\?\UNC\server\share`)
 * are valid for file APIs but unreadable in the interface. This keeps the
 * path usable while showing the normal form.
 */
export function prettyPath(value: string): string {
  if (!value) return value
  let path = value
  if (/^\\\\\?\\UNC\\/i.test(path)) path = `\\\\${path.slice(8)}`
  else if (/^\\\\\?\\[A-Za-z]:/.test(path)) path = path.slice(4)
  else if (/^\/\/\?\/UNC\//i.test(path)) path = `//${path.slice(8)}`
  else if (/^\/\/\?\/[A-Za-z]:/.test(path)) path = path.slice(4)
  return path
}
