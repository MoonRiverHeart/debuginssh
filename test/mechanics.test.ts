import assert from 'node:assert/strict'
import test from 'node:test'

const {
  commandEntityOrder,
  defaultLogCategories,
  logCategoryMask,
  migrateLogCategories,
  normalizeLogCategories,
  normalizeTerminalRenderer,
  normalizeUpdateChannel,
  DEFAULT_TERMINAL_RENDERER,
  TERMINAL_RENDERER_FALLBACK,
  DEFAULT_UPDATE_CHANNEL,
  commandTemplateParameterCount,
  renderCommandTemplate,
  removeCommandFolder,
  capTerminalOutput,
  hasAlternateScreenTransition,
  terminalOutputDropNotice,
  utf8ByteLength,
  TERMINAL_OUTPUT_BATCH_BYTES,
  TERMINAL_OUTPUT_BUDGET_BYTES,
  TERMINAL_OUTPUT_MAX_BATCHES,
  TERMINAL_OUTPUT_MAX_BATCHES_PER_TAB,
  TERMINAL_OUTPUT_RESYNC_NOTICE,
  TERMINAL_OUTPUT_WARN_INTERVAL_MS,
} = await import('../src/mechanics.ts')

test('the placeholder grammar is the native 1-based [p#N]', () => {
  assert.equal(commandTemplateParameterCount('echo [p#1] [p#2]'), 2)
  assert.equal(commandTemplateParameterCount('grep ":[p#1]"'), 1)
  assert.equal(commandTemplateParameterCount('echo [p#9] [p#2]'), 9)
  assert.equal(commandTemplateParameterCount('echo [p#0] [p#x] [p#]'), 0)
  assert.equal(commandTemplateParameterCount('echo plain'), 0)
})

test('renderCommandTemplate replaces only in-range values and keeps other tokens', () => {
  assert.equal(renderCommandTemplate('echo [p#1] [p#2]', ['hello', 'world']), 'echo hello world')
  assert.equal(renderCommandTemplate('echo [p#1] [p#3]', ['a', 'b']), 'echo a [p#3]')
  assert.equal(renderCommandTemplate('echo [p#0] [p#1]', ['a']), 'echo [p#0] a')
  assert.equal(renderCommandTemplate('echo [p#01]', ['first']), 'echo first')
  assert.equal(renderCommandTemplate('echo [p#1]', ['']), 'echo ')
  assert.equal(renderCommandTemplate('echo [p#99999999999999999999]', ['a']), 'echo [p#99999999999999999999]')
})

test('deleting a folder reparents commands and sub-folders to its parent', () => {
  const commands = [
    { id: 'c1', parentId: 'child' },
    { id: 'c2', parentId: 'root' },
    { id: 'c3', parentId: 'other' },
  ]
  const folders = [
    { id: 'root', parentId: '' },
    { id: 'child', parentId: 'root' },
    { id: 'other', parentId: 'root' },
  ]
  const result = removeCommandFolder(commands, folders, 'child')
  assert.deepEqual(
    result.commands.map((command) => [command.id, command.parentId]),
    [
      ['c1', 'root'],
      ['c2', 'root'],
      ['c3', 'other'],
    ],
  )
  assert.deepEqual(
    result.folders.map((folder) => folder.id),
    ['root', 'other'],
  )
})

test('native order values are whole Unix epoch milliseconds', () => {
  assert.equal(commandEntityOrder(1_700_000_000_012.9), 1_700_000_000_012)
  assert.equal(commandEntityOrder(-5), 0)
})

test('14 native log categories default to off and keep their native order', () => {
  const categories = defaultLogCategories()
  assert.equal(Object.keys(categories).length, 14)
  assert.equal(logCategoryMask(categories), 0)
  assert.deepEqual(Object.keys(categories).slice(0, 4), ['app', 'workspace', 'connection', 'terminal'])
})

test('categories pack into the native 14-bit mask', () => {
  const categories = defaultLogCategories()
  categories.app = true
  categories.other = true
  assert.equal(logCategoryMask(categories), (1 << 0) | (1 << 13))
})

test('normalizeLogCategories accepts known booleans and drops everything else', () => {
  const result = normalizeLogCategories({ app: true, terminal: false, nope: true, connection: 'yes' })
  assert.equal(result.app, true)
  assert.equal(result.terminal, false)
  assert.equal(result.connection, false)
  assert.equal(Object.keys(result).length, 14)
})

test('the legacy 0x3feb map migrates to all off only below version 2', () => {
  const legacy = defaultLogCategories()
  for (const category of Object.keys(legacy) as Array<keyof typeof legacy>) legacy[category] = true
  legacy.connection = false
  legacy.monitoring = false
  assert.equal(logCategoryMask(legacy), 0x3feb)
  assert.equal(logCategoryMask(migrateLogCategories(legacy, 1)), 0)
  assert.equal(migrateLogCategories(legacy, 2).connection, false)
  assert.equal(migrateLogCategories(legacy, 2).app, true)
})


test('terminal output budget is the native eight 16 KiB batches per tab', () => {
  assert.equal(TERMINAL_OUTPUT_BATCH_BYTES, 16384)
  assert.equal(TERMINAL_OUTPUT_MAX_BATCHES_PER_TAB, 8)
  assert.equal(TERMINAL_OUTPUT_BUDGET_BYTES, 131072)
  assert.equal(TERMINAL_OUTPUT_MAX_BATCHES, 127)
  assert.equal(TERMINAL_OUTPUT_WARN_INTERVAL_MS, 30000)
})

test('utf8ByteLength counts the bytes the native queue counts', () => {
  assert.equal(utf8ByteLength('abc'), 3)
  assert.equal(utf8ByteLength('终端'), 6)
  assert.equal(utf8ByteLength('😀'), 4)
})

test('terminal output cap keeps the newest lines and reports dropped bytes', () => {
  const line = 'x'.repeat(999)
  const lines = Array.from({ length: 200 }, (_, index) => `line ${index} ${line}`)
  const capped = capTerminalOutput(lines, (value) => value)
  assert.ok(capped.lines.length < lines.length)
  assert.equal(capped.lines.at(-1), lines.at(-1))
  assert.ok(capped.droppedBytes > 0)
  assert.equal(capped.alternateScreen, false)
  assert.equal(capped.droppedLines + capped.lines.length, lines.length)
})

test('dropping an alternate-screen switch asks the user to resync', () => {
  assert.equal(hasAlternateScreenTransition('\u001b[?1049h'), true)
  assert.equal(hasAlternateScreenTransition('\u001b[?47l'), true)
  assert.equal(hasAlternateScreenTransition('\u001b[?25h'), false)
  const lines = [
    `start \u001b[?1049h ${'y'.repeat(1000)}`,
    ...Array.from({ length: 200 }, (_, index) => `line ${index} ${'x'.repeat(999)}`),
  ]
  const capped = capTerminalOutput(lines, (value) => value)
  assert.equal(capped.alternateScreen, true)
})

test('drop notices use the exact native wording', () => {
  assert.equal(
    terminalOutputDropNotice(1234),
    '[FileTerm: local terminal output dropped 1234 bytes while the renderer was busy]',
  )
  assert.equal(
    TERMINAL_OUTPUT_RESYNC_NOTICE,
    '[FileTerm: dropped output may include alternate screen transitions; terminal state may be inconsistent \u2014 run `reset` or Ctrl+L to resync]',
  )
})


test('one oversized line is kept instead of emptying the terminal', () => {
  const huge = 'x'.repeat(200_000)
  const capped = capTerminalOutput([huge], (value) => value)
  assert.deepEqual(capped.lines, [huge])
  assert.equal(capped.droppedBytes, 0)
})

test('terminalRenderer keeps webgl and rewrites everything else to dom', () => {
  /* app_get_ui_preferences 0x19da6ce builds "webgl"; normalize 0x19e3ed7
     accepts it, and 0x19e3f15 rewrites every other value to "dom". */
  assert.equal(DEFAULT_TERMINAL_RENDERER, 'webgl')
  assert.equal(TERMINAL_RENDERER_FALLBACK, 'dom')
  assert.equal(normalizeTerminalRenderer('webgl'), 'webgl')
  assert.equal(normalizeTerminalRenderer('dom'), 'dom')
  assert.equal(normalizeTerminalRenderer('canvas'), 'dom')
  assert.equal(normalizeTerminalRenderer('WebGL'), 'dom')
  assert.equal(normalizeTerminalRenderer(undefined), 'dom')
})

test('updateChannel keeps stable and rewrites everything else to beta', () => {
  /* default "beta" at 0x19da781; normalize 0x19e42d8 accepts "stable"
     (0x19e42f2) and 0x19e4338 rewrites anything else to "beta". */
  assert.equal(DEFAULT_UPDATE_CHANNEL, 'beta')
  assert.equal(normalizeUpdateChannel('beta'), 'beta')
  assert.equal(normalizeUpdateChannel('stable'), 'stable')
  assert.equal(normalizeUpdateChannel('nightly'), 'beta')
  assert.equal(normalizeUpdateChannel(''), 'beta')
  assert.equal(normalizeUpdateChannel(undefined), 'beta')
})
