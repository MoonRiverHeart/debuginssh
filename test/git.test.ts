import assert from 'node:assert/strict'
import test from 'node:test'

const { gitStatusCommand, parseGitStatus } = await import('../src/git.ts')

test('a porcelain-v2 status becomes branch, counts and the last commit (#34)', () => {
  const output = [
    '/home/me/project',
    '__DEBUGINSSH_GIT_STATUS__',
    '# branch.oid 1234567890abcdef',
    '# branch.head main',
    '# branch.upstream origin/main',
    '# branch.ab +2 -1',
    '1 M. N... 100644 100644 100644 aaaaaaa bbbbbbb src/app.ts',
    '1 .M N... 100644 100644 100644 aaaaaaa bbbbbbb README.md',
    '? notes.txt',
    'u UU N... 100644 100644 100644 100644 aaaaaaa bbbbbbb ccccccc conflict.txt',
    '__DEBUGINSSH_GIT_LOG__',
    'abc1234' + String.fromCharCode(31) + 'Ann' + String.fromCharCode(31) + '2 hours ago' + String.fromCharCode(31) + 'Fix the parser',
  ].join('\n')
  const status = parseGitStatus(output)
  assert.ok(status)
  assert.equal(status.root, '/home/me/project')
  assert.equal(status.branch, 'main')
  assert.equal(status.upstream, 'origin/main')
  assert.equal(status.ahead, 2)
  assert.equal(status.behind, 1)
  assert.equal(status.staged, 1)
  assert.equal(status.modified, 1)
  assert.equal(status.untracked, 1)
  assert.equal(status.conflicted, 1)
  assert.equal(status.clean, false)
  assert.equal(status.commit?.hash, 'abc1234')
  assert.equal(status.commit?.subject, 'Fix the parser')
})

test('a directory outside a repository has no status', () => {
  const output = [
    'fatal: not a git repository (or any of the parent directories): .git',
    '__DEBUGINSSH_GIT_STATUS__',
    'fatal: not a git repository (or any of the parent directories): .git',
    '__DEBUGINSSH_GIT_LOG__',
    'fatal: not a git repository (or any of the parent directories): .git',
  ].join('\n')
  assert.equal(parseGitStatus(output), null)
})

test('the command is read-only, quoted and platform-aware', () => {
  const unix = gitStatusCommand("/tmp/it's here")
  assert.match(unix, /git -C '/)
  assert.match(unix, /status --porcelain=v2 --branch/)
  assert.match(unix, /log -1/)
  assert.ok(!/commit|push|checkout|reset/.test(unix))
  const windows = gitStatusCommand('C:\\Users\\me\\project')
  assert.match(windows, /git -C "C:\\Users\\me\\project"/)
})
