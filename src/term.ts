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
