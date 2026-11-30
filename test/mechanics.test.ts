import assert from 'node:assert/strict'
import test from 'node:test'

const {
  commandEntityOrder,
  defaultLogCategories,
  logCategoryMask,
  migrateLogCategories,
  normalizeLogCategories,
  commandTemplateParameterCount,
  renderCommandTemplate,
  removeCommandFolder,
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
