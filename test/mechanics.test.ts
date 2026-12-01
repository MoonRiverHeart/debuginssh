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
  CONNECTION_DEFAULT_GROUP,
  hydrateConnectionProfiles,
  initialRemotePath,
  normalizeDeviceMode,
  sortConnectionsByRecent,
  stampConnectionProfile,
  touchConnectionProfile,
  formatLastUsedAt,
  MONITORING_INTERVAL_CHOICES,
  MONITORING_INTERVAL_BITMASK,
  MONITORING_INTERVAL_MAX_SECONDS,
  normalizeMonitoringInterval,
  REMOTE_COMMAND_MAX_BYTES,
  REMOTE_COMMAND_EMPTY_ERROR,
  REMOTE_COMMAND_TOO_LONG_ERROR,
  validateRemoteCommand,
  NETWORK_DEVICE_OUTPUT_MAX_BYTES,
  truncateNetworkDeviceOutput,
  PRIVILEGED_PASSWORD_MAX_BYTES,
  PRIVILEGED_PASSWORD_ERROR,
  validatePrivilegedPassword,
  FILE_SIZE_STEP,
  FILE_SIZE_UNITS,
  formatFileSize,
  joinRemotePath,
  parentRemotePath,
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

const {
  PROXY_ERRORS,
  PROXY_KINDS,
  PROXY_JUMP_CONFLICT_MESSAGE,
  createProxyRule,
  hasProxyJumpConflict,
  hydrateProxyRules,
  normalizeProxyKind,
  proxyInUseMessage,
  proxyKindFromLabel,
  proxyUsageNames,
  updateProxyRule,
  validateProxyInput,
} = await import('../src/mechanics.ts')

test('proxy validation follows save: name, host, port, then type', () => {
  /* save 0x29660e0 builds these four messages from .rodata 0x14d6000. */
  assert.equal(PROXY_KINDS.join(','), 'socks5,http')
  assert.deepEqual(validateProxyInput({ name: '  ', kind: 'socks5', host: 'h', port: 1080 }), {
    ok: false,
    error: PROXY_ERRORS.name,
  })
  assert.deepEqual(validateProxyInput({ name: 'p', kind: 'socks5', host: ' ', port: 1080 }), {
    ok: false,
    error: PROXY_ERRORS.host,
  })
  assert.deepEqual(validateProxyInput({ name: 'p', kind: 'socks5', host: 'h', port: 0 }), {
    ok: false,
    error: PROXY_ERRORS.port,
  })
  assert.deepEqual(validateProxyInput({ name: 'p', kind: 'socks5', host: 'h', port: 65536 }), {
    ok: false,
    error: PROXY_ERRORS.port,
  })
  assert.deepEqual(validateProxyInput({ name: 'p', kind: 'SOCKS5', host: 'h', port: 1080 }), {
    ok: false,
    error: PROXY_ERRORS.type,
  })
})

test('proxy validation trims only name/host and drops empty credentials', () => {
  const result = validateProxyInput({
    name: '  Home proxy  ',
    kind: 'http',
    host: ' proxy.example.com ',
    port: '8080',
    username: '  user ',
    password: '  secret ',
  })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.value.name, 'Home proxy')
  assert.equal(result.value.host, 'proxy.example.com')
  assert.equal(result.value.port, 8080)
  assert.equal(result.value.kind, 'http')
  /* Option<String> is not trimmed in save; only the empty case becomes None. */
  assert.equal(result.value.username, '  user ')
  assert.equal(result.value.password, '  secret ')
  const empty = validateProxyInput({
    name: 'p',
    kind: 'socks5',
    host: 'h',
    port: 1,
    username: '',
    password: '',
  })
  assert.equal(empty.ok, true)
  if (empty.ok) {
    assert.equal('username' in empty.value, false)
    assert.equal('password' in empty.value, false)
  }
})

test('new proxies get a UUID and equal timestamps; edits keep createdAt', () => {
  const value = {
    name: 'P',
    kind: 'socks5' as const,
    host: 'h',
    port: 1080,
  }
  const created = createProxyRule(value, 1_700_000_000_123, '11111111-1111-4111-8111-111111111111')
  assert.equal(created.id, '11111111-1111-4111-8111-111111111111')
  assert.equal(created.createdAt, 1_700_000_000_123)
  assert.equal(created.updatedAt, 1_700_000_000_123)
  const edited = updateProxyRule(created, { ...value, name: 'P2', port: 1081 }, 1_700_000_000_999)
  assert.equal(edited.createdAt, 1_700_000_000_123)
  assert.equal(edited.updatedAt, 1_700_000_000_999)
  assert.equal(edited.name, 'P2')
  assert.equal(edited.port, 1081)
})

test('the stored record uses exactly the native proxy type ids', () => {
  assert.equal(normalizeProxyKind('socks5'), 'socks5')
  assert.equal(normalizeProxyKind('http'), 'http')
  assert.equal(normalizeProxyKind('HTTP'), null)
  assert.equal(normalizeProxyKind('SOCKS5'), null)
  assert.equal(proxyKindFromLabel('HTTP CONNECT'), 'http')
  assert.equal(proxyKindFromLabel('SOCKS5'), 'socks5')
  assert.equal(proxyKindFromLabel('SSH 隧道'), null)
})

test('hydration keeps native records and drops tunnels and invalid ports', () => {
  const rules = hydrateProxyRules([
    {
      id: 'a',
      name: ' Legit ',
      kind: 'SOCKS5',
      host: ' 10.0.0.1 ',
      port: 1080,
      username: 'u',
      createdAt: 10,
      updatedAt: 20,
    },
    { id: 'b', name: 'Tunnel', kind: 'SSH 隧道', host: 'h', port: 22 },
    { id: 'c', name: 'Zero', kind: 'http', host: 'h', port: 0 },
    { id: 'a', name: 'Duplicate', kind: 'http', host: 'h', port: 8080 },
    { id: 'd', name: 'HTTP', type: 'HTTP CONNECT', host: 'h', port: 8080 },
    'not a record',
  ])
  assert.deepEqual(
    rules.map((rule) => [rule.id, rule.name, rule.kind, rule.host, rule.port]),
    [
      ['a', 'Legit', 'socks5', '10.0.0.1', 1080],
      ['d', 'HTTP', 'http', 'h', 8080],
    ],
  )
})

test('delete is refused with the exact native message and bound names', () => {
  const connections = [
    { name: ' 生产 Web ' },
    { name: '' },
    { name: '其它' },
  ]
  const bound = connections.slice(0, 2).map((connection, index) => ({
    ...connection,
    proxyId: index === 0 ? 'p1' : 'p1',
  }))
  assert.deepEqual(proxyUsageNames(bound, 'p1'), ['生产 Web', '未命名连接'])
  assert.equal(
    proxyInUseMessage(['生产 Web', '未命名连接']),
    '该代理正在被以下 2 个连接使用，请先解绑再删除：生产 Web、未命名连接',
  )
})

test('an SSH profile cannot use a proxy and jump hosts together', () => {
  /* resolve_ssh_route's refusal string at 0x3daa7d. */
  assert.equal(hasProxyJumpConflict({ type: 'SSH/SFTP', proxyId: 'p', jumpHosts: ['a'] }), true)
  assert.equal(hasProxyJumpConflict({ type: 'SSH/SFTP', proxyId: 'p', jumpHosts: [] }), false)
  assert.equal(hasProxyJumpConflict({ type: 'SSH/SFTP', jumpHosts: ['a'] }), false)
  assert.equal(hasProxyJumpConflict({ type: 'Telnet', proxyId: 'p', jumpHosts: ['a'] }), false)
  assert.ok(PROXY_JUMP_CONFLICT_MESSAGE.includes('代理与跳板机'))
})


test('initial_remote_path_for_profile trims and falls back per type', () => {
  /* 0x1e53200: ssh -> "." (0x2e), ftp -> "/" (0x2f), everything else -> "". */
  assert.equal(initialRemotePath('SSH/SFTP', '  /srv/app  '), '/srv/app')
  assert.equal(initialRemotePath('SSH/SFTP', '   '), '.')
  assert.equal(initialRemotePath('FTP', ''), '/')
  assert.equal(initialRemotePath('Telnet', ''), '')
  assert.equal(initialRemotePath('ssh', undefined), '.')
  assert.equal(initialRemotePath('ftp', null), '/')
})

test('configured_device_mode_for_profile only accepts SSH server/network-device', () => {
  /* 0x1e53390: type must be "ssh", exact 6/14-byte values. */
  assert.equal(normalizeDeviceMode('SSH/SFTP', 'server'), 'server')
  assert.equal(normalizeDeviceMode('SSH/SFTP', 'network-device'), 'network-device')
  assert.equal(normalizeDeviceMode('SSH/SFTP', 'desktop'), undefined)
  assert.equal(normalizeDeviceMode('SSH/SFTP', ''), undefined)
  assert.equal(normalizeDeviceMode('Telnet', 'server'), undefined)
  assert.equal(normalizeDeviceMode('FTP', 'network-device'), undefined)
})

test('heal_profiles inserts the native group and parentId defaults', () => {
  /* 0x215e100: group "默认" (e9bb98e8aea4), parentId "". */
  const [healed] = hydrateConnectionProfiles(
    [{ id: 'p1', type: 'SSH/SFTP', remotePath: '  ' }],
    1_700_000_000_123,
  )
  assert.equal(healed.group, CONNECTION_DEFAULT_GROUP)
  assert.equal(healed.group, '默认')
  assert.equal(healed.parentId, '')
  assert.equal(healed.remotePath, '  ')
  assert.equal(healed.deviceMode, undefined)
  assert.equal(healed.createdAt, 1_700_000_000_123)
  assert.equal(healed.lastUsedAt, 0)
})

test('touch_profile stamps whole epoch milliseconds and sorting follows it', () => {
  /* 0x215fab0 writes lastUsedAt = secs*1000 + nanos/1e6. */
  const touched = touchConnectionProfile({ id: 'p1', lastUsedAt: 0 }, 1_700_000_000_987.9)
  assert.equal(touched.lastUsedAt, 1_700_000_000_987)
  const sorted = sortConnectionsByRecent([
    { id: 'never', order: 1 },
    { id: 'old', lastUsedAt: 100, order: 2 },
    { id: 'new', lastUsedAt: 900, order: 3 },
  ])
  assert.deepEqual(sorted.map((profile) => profile.id), ['new', 'old', 'never'])
  assert.equal(formatLastUsedAt(0), '从未连接')
  assert.equal(formatLastUsedAt(1_000, 5_000), '刚刚')
  assert.equal(formatLastUsedAt(1_000, 125_000), '2 分钟前')
})

test('update keeps createdAt and refreshes updatedAt', () => {
  /* update_profile (0x2162930) preserves id/createdAt. */
  const saved = stampConnectionProfile(
    {
      id: 'p1',
      type: 'SSH/SFTP',
      group: '   ',
      remotePath: ' /srv ',
      createdAt: 10,
      updatedAt: 10,
      lastUsedAt: 50,
    },
    { createdAt: 10, lastUsedAt: 50 },
    1_700_000_000_000,
  )
  assert.equal(saved.group, CONNECTION_DEFAULT_GROUP)
  assert.equal(saved.remotePath, '/srv')
  assert.equal(saved.createdAt, 10)
  assert.equal(saved.updatedAt, 1_700_000_000_000)
  assert.equal(saved.lastUsedAt, 50)
})

test('resource monitoring accepts exactly the five native sample intervals', () => {
  /* 0x27e2c85 cmp rcx,0x3c / 0x27e2c8b mov rdx,0x1000000040008022 /
     0x27e2c95 bt rdx,rcx / 0x27e2c99 jae default (-> 1 s). */
  assert.deepEqual([...MONITORING_INTERVAL_CHOICES], [1, 5, 15, 30, 60])
  assert.equal(MONITORING_INTERVAL_MAX_SECONDS, 60)
  const bits = [...Array(64).keys()].filter((bit) => ((MONITORING_INTERVAL_BITMASK >> BigInt(bit)) & 1n) === 1n)
  assert.deepEqual(bits, [1, 5, 15, 30, 60])
  for (const seconds of MONITORING_INTERVAL_CHOICES) {
    assert.equal(normalizeMonitoringInterval(seconds), seconds)
  }
  for (const rejected of [2, 3, 10, 20, 45, 61, 120, 0, -5, 2.4]) {
    assert.equal(normalizeMonitoringInterval(rejected), 1)
  }
  assert.equal(normalizeMonitoringInterval(Number.NaN), 1)
  assert.equal(normalizeMonitoringInterval(Number.POSITIVE_INFINITY), 1)
})

test('validate_remote_exec_command trims, rejects empty and caps at 64 KiB', () => {
  /* 0x2856326 trim / 0x285634b je empty / 0x285637f cmp r14,0x10000 /
     0x2856386 jbe accept. Messages at 0x402980 and 0x3c3666. */
  assert.deepEqual(validateRemoteCommand('  uptime  '), {
    ok: true,
    value: 'uptime',
    bytes: 6,
  })
  assert.equal(validateRemoteCommand('').error, REMOTE_COMMAND_EMPTY_ERROR)
  assert.equal(validateRemoteCommand(' \t\r\n ').error, REMOTE_COMMAND_EMPTY_ERROR)
  assert.equal(REMOTE_COMMAND_MAX_BYTES, 65536)
  const exact = 'x'.repeat(REMOTE_COMMAND_MAX_BYTES)
  assert.equal(validateRemoteCommand(exact).ok, true)
  assert.equal(validateRemoteCommand(exact).bytes, 65536)
  const over = validateRemoteCommand(`  ${'x'.repeat(REMOTE_COMMAND_MAX_BYTES + 1)}  `)
  assert.equal(over.ok, false)
  assert.equal(over.error, REMOTE_COMMAND_TOO_LONG_ERROR)
  /* The native length is bytes, not UTF-16 code units. */
  const chinese = '终'.repeat(21845) /* 65535 bytes */
  assert.equal(validateRemoteCommand(chinese).ok, true)
  assert.equal(validateRemoteCommand(`${chinese}终`).ok, false)
})

test('network device output keeps the last 64 KiB on a UTF-8 boundary', () => {
  /* 0x28566b2 cmp rax,0x10001 / 0x28566d3 len-0x10000 / 0x28566f0-0x28566f5
     skip continuation bytes (signed cmp 0xbf, jg stops on ASCII/lead byte). */
  const short = 'show version'
  assert.deepEqual(truncateNetworkDeviceOutput(short), {
    text: short,
    truncated: false,
    bytes: 12,
    keptBytes: 12,
  })
  const ascii = 'x'.repeat(NETWORK_DEVICE_OUTPUT_MAX_BYTES + 10)
  const tail = truncateNetworkDeviceOutput(ascii)
  assert.equal(tail.truncated, true)
  assert.equal(tail.text, 'x'.repeat(NETWORK_DEVICE_OUTPUT_MAX_BYTES))
  assert.equal(tail.keptBytes, NETWORK_DEVICE_OUTPUT_MAX_BYTES)
  /* 21843 × 3 + 9 = 65538 bytes: byte 65538-65536 = 2 is the middle of the
     first 「终」, so the scan skips it and keeps 65535 bytes from the next one. */
  const chinese = `${'终'.repeat(21843)}${'A'.repeat(9)}`
  const cut = truncateNetworkDeviceOutput(chinese)
  assert.equal(cut.truncated, true)
  assert.equal(cut.keptBytes, 65535)
  assert.ok(cut.text.startsWith('终'))
  assert.ok(!cut.text.includes('\uFFFD'))
})

test('privileged command password is 1..4096 bytes with no control characters', () => {
  /* 0x28561d4 len-0x1001 / 0x2856263 cmp 0x20 / 0x28562e0 rejects 0x7f..0x9f;
     error text at 0x145af0c. */
  assert.equal(validatePrivilegedPassword('').ok, false)
  assert.equal(validatePrivilegedPassword('a').ok, true)
  assert.equal(validatePrivilegedPassword('x'.repeat(PRIVILEGED_PASSWORD_MAX_BYTES)).ok, true)
  assert.equal(PRIVILEGED_PASSWORD_MAX_BYTES, 4096)
  const tooLong = validatePrivilegedPassword('x'.repeat(PRIVILEGED_PASSWORD_MAX_BYTES + 1))
  assert.equal(tooLong.ok, false)
  assert.equal(tooLong.error, PRIVILEGED_PASSWORD_ERROR)
  assert.equal(validatePrivilegedPassword('abc\ndef').ok, false)
  assert.equal(validatePrivilegedPassword('abc\u0000def').ok, false)
  assert.equal(validatePrivilegedPassword('abc\u007f').ok, false)
  assert.equal(validatePrivilegedPassword('abc\u0085').ok, false)
})

test('file sizes use the native 1000-based B/KB/MB/GB/TB table', () => {
  /* format_bytes 0x27c5810: units at 0x1440a82, divisor 1000.0 at 0x3f9dc0,
     zero special case at 0x27c5905, precision threshold 10.0 at 0x3f93e8. */
  assert.deepEqual([...FILE_SIZE_UNITS], ['B', 'KB', 'MB', 'GB', 'TB'])
  assert.equal(FILE_SIZE_STEP, 1000)
  assert.equal(formatFileSize(0), '0 B')
  assert.equal(formatFileSize(-1), '0 B')
  assert.equal(formatFileSize(1), '1 B')
  assert.equal(formatFileSize(999), '999 B')
  assert.equal(formatFileSize(1000), '1.0 KB')
  assert.equal(formatFileSize(1500), '1.5 KB')
  assert.equal(formatFileSize(9500), '9.5 KB')
  assert.equal(formatFileSize(10_000), '10 KB')
  assert.equal(formatFileSize(999_999), '1000 KB')
  assert.equal(formatFileSize(1_000_000), '1.0 MB')
  assert.equal(formatFileSize(2_500_000), '2.5 MB')
  assert.equal(formatFileSize(1_000_000_000), '1.0 GB')
  assert.equal(formatFileSize(1_000_000_000_000), '1.0 TB')
  assert.equal(formatFileSize(1_000_000_000_000_000), '1000 TB')
})

test('remote POSIX paths follow join_remote_path and parent_remote_path', () => {
  /* join_remote_path 0x1a03ce0 (trailing-slash trim + one separator);
     parent_remote_path 0x1a03f40 (root fallback is "/"). */
  assert.equal(joinRemotePath('/home/user', 'file.txt'), '/home/user/file.txt')
  assert.equal(joinRemotePath('/home/user/', 'file.txt'), '/home/user/file.txt')
  assert.equal(joinRemotePath('/home/user///', 'file.txt'), '/home/user/file.txt')
  assert.equal(joinRemotePath('/', 'etc'), '/etc')
  assert.equal(joinRemotePath('', 'etc'), 'etc')
  assert.equal(joinRemotePath('/a', '/b'), '/a//b')
  assert.equal(parentRemotePath('/home/user/file.txt'), '/home/user')
  assert.equal(parentRemotePath('/home/user/'), '/home')
  assert.equal(parentRemotePath('/home'), '/')
  assert.equal(parentRemotePath('/'), '/')
  assert.equal(parentRemotePath('file.txt'), '/')
  assert.equal(parentRemotePath('a/b'), 'a')
})
