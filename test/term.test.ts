import assert from 'node:assert/strict'
import test from 'node:test'
import { prettyPath, renderTerminalChunk, renderTerminalLine } from '../src/term.ts'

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
