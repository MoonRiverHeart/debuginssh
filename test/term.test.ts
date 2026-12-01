import assert from 'node:assert/strict'
import test from 'node:test'
import { isCommandEcho } from '../src/features.ts'
import { decodeShellEscapes, displayWidth, hasScreenAddressing, looksLikeFullScreen, prettyPath, renderTerminalChunk, renderTerminalLine, TerminalScreen } from '../src/term.ts'

test('drops SGR colour runs, including truecolor and colon syntax', () => {
  const input = '\u001b[38;2;0;201;131m DESKTOP \u001b[0m\u001b[1;38:5:196mFAIL\u001b[0m'
  assert.equal(renderTerminalLine(input), ' DESKTOP FAIL')
})

test('applies carriage-return redraws instead of gluing them', () => {
  const zsh =
    '%' +
    ' '.repeat(30) +
    '\r\u001b[K\u001b[38;5;74m➜\u001b[0m  \u001b[1m~\u001b[0m ' +
    '\r\u001b[K\u001b[38;5;74m➜\u001b[0m  \u001b[1m~\u001b[0m l' +
    '\r\u001b[K\u001b[38;5;74m➜\u001b[0m  \u001b[1m~\u001b[0m ls'
  assert.equal(renderTerminalLine(zsh), '➜  ~ ls')
})

test('carriage return overwrites from column zero but keeps the tail', () => {
  assert.equal(renderTerminalLine('abc\rXY'), 'XYc')
  assert.equal(renderTerminalLine('abc\rXY\u001b[K'), 'XY')
  assert.equal(renderTerminalLine('progress 10%\rprogress 99%'), 'progress 99%')
})

test('backspaces and erase-to-end behave like the screen', () => {
  assert.equal(renderTerminalLine('ls abc\b\b\bdef'), 'ls def')
  assert.equal(renderTerminalLine('old text\u001b[2Knew'), 'new')
  assert.equal(renderTerminalLine('abcdef\u001b[3D\u001b[K'), 'abc')
})

test('OSC titles and cursor movement are not logged', () => {
  assert.equal(
    renderTerminalLine('\u001b]0;user@host: ~\u0007\u001b[?2004h命令 ok\u001b[?2004l'),
    '命令 ok',
  )
  assert.equal(renderTerminalLine('\u001b[1Aup one\u001b[1B'), 'up one')
})

test('an unfinished escape is reported as pending, not shown', () => {
  const whole = renderTerminalChunk('hello \u001b[38;2;')
  assert.equal(whole.text, 'hello')
  assert.equal(whole.pending, '\u001b[38;2;')
  assert.deepEqual(renderTerminalChunk('hello \u001b[38;2;1;2;3mworld'), {
    text: 'hello world',
    pending: '',
  })
})

test('CJK width and tabs keep edits aligned', () => {
  assert.equal(renderTerminalLine('中文\u001b[2D文'), '中文')
  assert.equal(renderTerminalLine('a\tb'), 'a       b')
})

test('Windows extended-length paths are shown in normal form', () => {
  assert.equal(prettyPath('\\\\?\\C:\\Users\\me\\Documents'), 'C:\\Users\\me\\Documents')
  assert.equal(prettyPath('\\\\?\\UNC\\server\\share\\file'), '\\\\server\\share\\file')
  assert.equal(prettyPath('/home/me'), '/home/me')
})

test('a real oh-my-zsh prompt redraw keeps only the final prompt', () => {
  const redraw =
    '\u001b]1;~\u0007\r\u001b[0m\u001b[27m\u001b[24m\u001b[J\u001b[01;32m➜  \u001b[36m~\u001b[00m \u001b[K\u001b[?1h\u001b=\u001b[?2004h' +
    '\u001b[1m\u001b[7m%\u001b[27m\u001b[1m\u001b[0m' +
    ' '.repeat(120) +
    '\r  \r\u001b]2;xiaoshunzhi@host:~\u0007\u001b]1;~\u0007\r\u001b[0m\u001b[27m\u001b[24m\u001b[J\u001b[01;32m➜  \u001b[36m~\u001b[00m \u001b[K\u001b[?1h\u001b=\u001b[?2004h'
  assert.equal(renderTerminalLine(redraw), '➜  ~')
})

test('full-screen output replays to one final screen, not every repaint (#36)', () => {
  assert.equal(hasScreenAddressing('plain log line'), false)
  assert.equal(hasScreenAddressing('\u001b[H\u001b[2Jtop'), true)
  assert.equal(hasScreenAddressing('\u001b[?1049hless'), true)
  const screen = new TerminalScreen(80, 8)
  screen.feedLine('\u001b[H\u001b[2Jtop - 10:00:00')
  screen.feedLine('load average: 0.10')
  screen.feedLine('\u001b[H\u001b[2Jtop - 10:00:01')
  screen.feedLine('load average: 0.20')
  assert.equal(screen.snapshot(), 'top - 10:00:01\nload average: 0.20')
  assert.match(screen.render('\u001b[3;1Hprocesses: 42'), /processes: 42/)
  assert.doesNotMatch(screen.snapshot(), /processes/)
})

test('GNU ls shell-escaped Chinese names are decoded for display (#37)', () => {
  const doc = "'dsh-badge-'$'\\346\\226\\207\\346\\241\\243''.md'"
  assert.equal(decodeShellEscapes(doc).trimEnd(), 'dsh-badge-文档.md')
  assert.equal(decodeShellEscapes("''$'\\345\\205\\245\\351\\227\\250'").trimEnd(), '入门')
  assert.equal(decodeShellEscapes('plain ASCII name.txt'), 'plain ASCII name.txt')
  assert.equal(decodeShellEscapes("$'\\346\\226\\207'").trimEnd(), '文')
  /* The escaped spelling is wider than the decoded name; padding keeps the
     columns that follow aligned (#47). */
  const padded = decodeShellEscapes(doc)
  assert.equal(displayWidth(padded), doc.length)
  assert.ok(padded.endsWith(' '.repeat(doc.length - displayWidth('dsh-badge-文档.md'))))
})

test('only the echoed command line is recognised, never real output (#38)', () => {
  assert.equal(isCommandEcho('➜  ~ pwd', 'pwd'), true)
  assert.equal(isCommandEcho('user@host:~$ ls -la', 'ls -la'), true)
  assert.equal(isCommandEcho('C:\\Users\\me> dir', 'dir'), true)
  assert.equal(isCommandEcho('/home/me', 'pwd'), false)
  assert.equal(isCommandEcho('a log line that mentions pwd', 'pwd'), false)
  assert.equal(isCommandEcho('pwd', 'pwd'), true)
})

test('a lone clear or cursor-home is not treated as a full-screen program (#48)', () => {
  assert.equal(looksLikeFullScreen('clear', ['\u001b[H\u001b[2J']), false)
  assert.equal(looksLikeFullScreen('pwd', ['\u001b[H', '/home/me']), false)
  assert.equal(looksLikeFullScreen('top', ['\u001b[H\u001b[2Jtop - 10:00:00', 'load 0.1']), true)
  assert.equal(looksLikeFullScreen('less file', ['\u001b[?1049h', 'content', '\u001b[?1049l']), true)
  assert.equal(looksLikeFullScreen('clear', ['\u001b[H\u001b[2J', '\u001b[H\u001b[2J']), false)
})
