import assert from 'node:assert/strict'
import test from 'node:test'

const {
  AI_BEAUTIFY_TIMEOUT_DEFAULT,
  AI_COMMAND_DEFAULT,
  AI_TIMEOUT_DEFAULT,
  BACKGROUND_BLUR_DEFAULT,
  BACKGROUND_OPACITY_DEFAULT,
  FILTER_HISTORY_LIMIT,
  STAGING_LIMIT,
  TERMINAL_LINE_HEIGHT_DEFAULT,
  buildAiBeautifyPrompt,
  buildAiFailurePrompt,
  buildAiPromptFromText,
  aiAnalysisKey,
  buildLogUnits,
  filterTerminalLines,
  clampBackgroundBlur,
  connectionAuthMode,
  clampBackgroundOpacity,
  clampLineHeight,
  createStagedEntry,
  filterLogUnits,
  filterStagedEntries,
  friendlyServiceError,
  groupLogLines,
  lastSentence,
  matchFilterHistory,
  normalizeAiRecords,
  normalizeAiSettings,
  normalizeStoredPort,
  resolveConnectionPort,
  connectionPortLabel,
  looksLikeSshService,
  normalizeBackground,
  normalizeFilterHistory,
  normalizeStagedEntries,
  pushFilterHistory,
  STALE_SERVICE_MESSAGE,
  unitPlainText,
} = await import('../src/features.ts')

const { defaultOverviewPreferences, migrateOverviewPreferences } = await import('../src/mechanics.ts')
const { sanitizeBeautifiedHtml, validateBeautifiedHtml } = await import('../src/beautify.ts')

function line(id, message, extra = {}) {
  return {
    id,
    time: '10:00:00.000',
    level: 'INFO',
    source: 'shell',
    message,
    raw: message,
    ...extra,
  }
}

test('line height defaults to the narrowest readable value and clamps', () => {
  assert.equal(TERMINAL_LINE_HEIGHT_DEFAULT, 1.12)
  assert.equal(clampLineHeight(0.2), 1)
  assert.equal(clampLineHeight(9), 2)
  assert.equal(clampLineHeight(1.257), 1.26)
  assert.equal(clampLineHeight(Number.NaN), 1.12)
})

test('background settings clamp opacity/blur and reject non-data images', () => {
  assert.equal(BACKGROUND_OPACITY_DEFAULT, 0.28)
  assert.equal(BACKGROUND_BLUR_DEFAULT, 6)
  assert.equal(clampBackgroundOpacity(-1), 0)
  assert.equal(clampBackgroundOpacity(2), 1)
  assert.equal(clampBackgroundBlur(-4), 0)
  assert.equal(clampBackgroundBlur(999), 40)
  const kept = normalizeBackground({ image: 'data:image/jpeg;base64,abc', opacity: 2, blur: 5.6 })
  assert.equal(kept.image, 'data:image/jpeg;base64,abc')
  assert.equal(kept.opacity, 1)
  assert.equal(kept.blur, 6)
  assert.equal(normalizeBackground({ image: 'https://example.com/a.jpg' }).image, '')
})

test('filter history is newest-first, de-duplicated and limited', () => {
  let history = []
  history = pushFilterHistory(history, 'error')
  history = pushFilterHistory(history, 'timeout')
  history = pushFilterHistory(history, 'ERROR')
  assert.deepEqual(history, ['ERROR', 'timeout'])
  for (let index = 0; index < FILTER_HISTORY_LIMIT + 5; index += 1) {
    history = pushFilterHistory(history, `q-${index}`)
  }
  assert.equal(history.length, FILTER_HISTORY_LIMIT)
  assert.equal(history[0], `q-${FILTER_HISTORY_LIMIT + 4}`)
  assert.deepEqual(matchFilterHistory(['timeout', 'error'], 'time'), ['timeout'])
  assert.deepEqual(normalizeFilterHistory([' a ', 'A', 2, 'b']), ['a', 'b'])
})

test('consecutive INFO rows from the same source share one meta row', () => {
  const rows = [
    line('1', 'one'),
    line('2', 'two'),
    line('3', 'warn', { level: 'WARN' }),
    line('4', 'warn 2', { level: 'WARN' }),
    line('5', 'three'),
  ]
  assert.deepEqual(groupLogLines(rows), [true, false, true, true, true])
  const otherSource = [line('1', 'one'), line('2', 'two', { source: 'local' })]
  assert.deepEqual(groupLogLines(otherSource), [true, true])
  const later = [line('1', 'one'), { ...line('2', 'two'), time: '10:00:05.000' }]
  assert.deepEqual(groupLogLines(later), [true, false])
})

test('log lines are split into one unit per submitted command', () => {
  const rows = [
    line('banner', '已连接'),
    {
      ...line('mark-1', 'df -h'),
      source: 'prompt',
      unitId: 'u1',
      unitCommand: 'df -h',
      unitExit: 0,
    },
    line('out-1', 'Filesystem', { unitId: 'u1' }),
    {
      ...line('mark-2', 'false'),
      source: 'prompt',
      unitId: 'u2',
      unitCommand: 'false',
      unitExit: 1,
    },
    line('out-2', 'boom', { unitId: 'u2', level: 'ERROR' }),
  ]
  const units = buildLogUnits(rows)
  assert.equal(units.length, 3)
  assert.equal(units[0].id, 'session')
  assert.equal(units[0].lines.length, 1)
  assert.equal(units[1].command, 'df -h')
  assert.equal(units[1].status, 'done')
  assert.equal(units[2].status, 'failed')
  assert.equal(units[2].level, 'ERROR')
  assert.equal(unitPlainText(units[1]), '$ df -h\nFilesystem')
})

test('staging entries round-trip, filter and cap', () => {
  const unit = buildLogUnits([
    { ...line('m', 'tail app.log'), source: 'prompt', unitId: 'u', unitCommand: 'tail app.log' },
    line('l1', 'ERROR timeout', { unitId: 'u', level: 'ERROR' }),
  ])[0]
  const entry = createStagedEntry(unit, 'host-1', 123)
  assert.equal(entry.title, 'tail app.log')
  assert.equal(entry.lineCount, 1)
  assert.equal(entry.level, 'ERROR')
  assert.match(entry.content, /ERROR timeout/)
  assert.equal(filterStagedEntries([entry], 'host-1').length, 1)
  assert.equal(filterStagedEntries([entry], 'nothing').length, 0)
  const normalized = normalizeStagedEntries([entry, { content: '' }, null])
  assert.equal(normalized.length, 1)
  const many = Array.from({ length: STAGING_LIMIT + 4 }, (_, index) => ({
    ...entry,
    id: `s-${index}`,
  }))
  assert.equal(normalizeStagedEntries(many).length, STAGING_LIMIT)
})

test('AI settings normalise and the prompt carries the command and output', () => {
  assert.equal(normalizeAiSettings({}).command, AI_COMMAND_DEFAULT)
  assert.equal(normalizeAiSettings({}).enabled, false)
  assert.equal(normalizeAiSettings({}).analyzeTimeoutSeconds, AI_TIMEOUT_DEFAULT)
  assert.equal(normalizeAiSettings({}).beautifyTimeoutSeconds, AI_BEAUTIFY_TIMEOUT_DEFAULT)
  /* One old shared timeout still migrates into both modes. */
  const legacy = normalizeAiSettings({ enabled: true, timeoutSeconds: 5 })
  assert.equal(legacy.analyzeTimeoutSeconds, 20)
  assert.equal(legacy.beautifyTimeoutSeconds, 20)
  const split = normalizeAiSettings({
    analyzeTimeoutSeconds: 90,
    beautifyTimeoutSeconds: 1200,
  })
  assert.equal(split.analyzeTimeoutSeconds, 90)
  assert.equal(split.beautifyTimeoutSeconds, 900)
  assert.equal(normalizeAiSettings({ command: '  ' }).command, AI_COMMAND_DEFAULT)
  const prompt = buildAiPromptFromText('systemctl status', 'failed: api.service', 'prod-1')
  assert.match(prompt, /prod-1/)
  assert.match(prompt, /systemctl status/)
  assert.match(prompt, /failed: api\.service/)
  assert.match(prompt, /排查/)
})

test('the AI footer keeps the last real sentence, not a table or fence (#54)', () => {
  assert.equal(lastSentence('## 结论\n\n服务正常，CPU 偏高。'), '服务正常，CPU 偏高。')
  assert.equal(
    lastSentence('第一句。\n\n| 指标 | 值 |\n| --- | --- |\n| CPU | 90% |\n\n建议先扩容，再观察 10 分钟。'),
    '建议先扩容，再观察 10 分钟。',
  )
  assert.equal(lastSentence('```\ncpu 90%\n```'), '')
  assert.ok(lastSentence('很长的一句话'.repeat(50)).endsWith('…'))
})

test('overview opens on the recent connections only and keeps custom choices', () => {
  const fresh = defaultOverviewPreferences()
  assert.equal(fresh.visible.recent, true)
  assert.equal(fresh.visible.stats, false)
  assert.equal(fresh.visible.allConnections, false)
  assert.equal(fresh.visible.quickActions, false)
  assert.equal(migrateOverviewPreferences(fresh, 2).visible.recent, true)
  const oldDefault = {
    order: ['stats', 'recent', 'allConnections', 'quickActions'],
    visible: { stats: true, recent: true, allConnections: true, quickActions: true },
  }
  const migrated = migrateOverviewPreferences(oldDefault, 1)
  assert.equal(migrated.visible.recent, true)
  assert.equal(migrated.visible.stats, false)
  const custom = {
    order: ['recent', 'stats', 'allConnections', 'quickActions'],
    visible: { stats: true, recent: true, allConnections: false, quickActions: false },
  }
  assert.deepEqual(migrateOverviewPreferences(custom, 1).visible, custom.visible)
})


test('Telnet profiles collect no credentials; FTP only takes a password (#21)', () => {
  assert.equal(connectionAuthMode('SSH/SFTP'), 'ssh')
  assert.equal(connectionAuthMode('FTP'), 'password')
  assert.equal(connectionAuthMode('Telnet'), 'none')
})

test('toolbar search narrows command cells by their command (#24)', () => {
  const units = buildLogUnits([
    line('a', '', { unitId: 'u1', unitCommand: 'df -h', unitExit: 0 }),
    line('b', 'Filesystem', { unitId: 'u1' }),
    line('c', '', { unitId: 'u2', unitCommand: 'systemctl status nginx', unitExit: 0 }),
    line('d', 'active (running)', { unitId: 'u2' }),
    line('e', '', { unitId: 'u3', unitCommand: 'echo "ERROR"', unitExit: 0 }),
    line('f', 'ERROR', { unitId: 'u3' }),
  ])
  assert.equal(filterLogUnits(units, '').length, 3)
  assert.deepEqual(filterLogUnits(units, 'DF').map((unit) => unit.id), ['u1'])
  assert.deepEqual(filterLogUnits(units, 'error').map((unit) => unit.id), ['u3'])
  assert.deepEqual(filterLogUnits(units, '  nginx ').map((unit) => unit.id), ['u2'])
  assert.equal(filterLogUnits(units, 'missing').length, 0)
  /* The search is by the command only, not by the output text. */
  assert.equal(filterLogUnits(units, 'Filesystem').length, 0)
})

test('an old helper 404 becomes an upgrade instruction (#22)', () => {
  assert.equal(friendlyServiceError('未知的接口'), STALE_SERVICE_MESSAGE)
  assert.equal(friendlyServiceError('Unknown endpoint'), STALE_SERVICE_MESSAGE)
  assert.equal(friendlyServiceError('Permission denied'), 'Permission denied')
  assert.equal(friendlyServiceError('File not found'), 'File not found')
  assert.match(STALE_SERVICE_MESSAGE, /一键启动服务/)
})


test('port 0 is kept and means the protocol default (#27)', () => {
  assert.equal(normalizeStoredPort('0'), 0)
  assert.equal(normalizeStoredPort(''), 0)
  assert.equal(normalizeStoredPort('abc'), 0)
  assert.equal(normalizeStoredPort('65536'), 65535)
  assert.equal(normalizeStoredPort('2222'), 2222)
  assert.equal(resolveConnectionPort('SSH/SFTP', 0), 22)
  assert.equal(resolveConnectionPort('Telnet', 0), 23)
  assert.equal(resolveConnectionPort('FTP', 0), 21)
  assert.equal(resolveConnectionPort('SSH/SFTP', 2222), 2222)
  assert.equal(connectionPortLabel('SSH/SFTP', 0), '默认 22')
  assert.equal(connectionPortLabel('Telnet', 0), '默认 23')
  assert.equal(connectionPortLabel('SSH/SFTP', 2222), '2222')
})

test('an SSH greeting on a Telnet port is recognised (#28)', () => {
  assert.equal(looksLikeSshService('SSH-2.0-OpenSSH_10.5'), true)
  assert.equal(looksLikeSshService('  SSH-1.99-dropbear'), true)
  assert.equal(looksLikeSshService('Invalid SSH identification string.'), true)
  assert.equal(looksLikeSshService('login as: '), false)
  assert.equal(looksLikeSshService('Welcome to Ubuntu 24.04'), false)
})

test('beautify and failure prompts carry the request and the facts (#32/#35)', () => {
  const beautify = buildAiBeautifyPrompt('df -h', 'Filesystem Size Used', 'web-1', '用表格汇总')
  assert.match(beautify, /HTML/)
  assert.match(beautify, /不改变内容|逐行保留原文/)
  assert.match(beautify, /用表格汇总/)
  assert.match(beautify, /df -h/)
  assert.match(beautify, /web-1/)
  const failure = buildAiFailurePrompt({
    host: '10.0.0.8',
    port: 22,
    type: 'SSH/SFTP',
    username: 'deploy',
    error: 'connect ECONNREFUSED',
    log: 'debug1: connecting',
  })
  assert.match(failure, /10\.0\.0\.8:22/)
  assert.match(failure, /deploy/)
  assert.match(failure, /ECONNREFUSED/)
  assert.match(failure, /debug1: connecting/)
  assert.match(failure, /表格/)
})

test('saved AI records are validated, capped and look-up-stable (#31)', () => {
  const key = aiAnalysisKey('analyze', 'ls', 'a b c', 'host')
  assert.equal(key, aiAnalysisKey('analyze', 'ls', 'a b c', 'host'))
  assert.notEqual(key, aiAnalysisKey('beautify', 'ls', 'a b c', 'host'))
  assert.notEqual(key, aiAnalysisKey('analyze', 'ls', 'a b c', 'host2'))

  const records = normalizeAiRecords({
    [key]: { status: 'done', text: '# ok', at: 5, mode: 'analyze', unitKey: 'u1' },
    bad: { status: 'running', text: 'x', at: 9 },
    empty: { status: 'done', text: '', at: 1 },
  })
  assert.deepEqual(Object.keys(records), [key])
  assert.equal(records[key].unitKey, 'u1')
  assert.equal(records[key].text, '# ok')
  assert.deepEqual(normalizeAiRecords(null), {})
})

test('beautified HTML is presentational only and keeps the original text (#45)', () => {
  const safe = sanitizeBeautifiedHtml(
    '<div class="bh-line" onclick="alert(1)" style="color:#f66; background:url(javascript:alert(1))">' +
      '<span>hello</span><script>alert(2)</script><a href="javascript:alert(3)">x</a></div>',
  )
  assert.doesNotMatch(safe.html, /onclick|script|javascript:|url\(/i)
  assert.match(safe.html, /bh-line/)
  assert.match(safe.html, /color: #f66/)
  assert.match(safe.text, /hello/)
  assert.doesNotMatch(safe.text, /alert/)

  const kept = validateBeautifiedHtml('<div class="bh-ok"><span>df -h</span><br>Filesystem</div>', 'df -h\nFilesystem')
  assert.equal(kept.ok, true)
  assert.match(kept.html, /bh-ok/)

  const rewritten = validateBeautifiedHtml('<div>完全不同的摘要</div>', 'df -h\nFilesystem')
  assert.equal(rewritten.ok, false)
  assert.match(rewritten.reason, /原文/)
})

test('a full-screen unit copies only its final screen (#36)', () => {
  const unit = buildLogUnits([
    { ...line('m', 'top'), source: 'prompt', unitId: 'top', unitCommand: 'top', unitExit: 0 },
    { ...line('a', 'top - 10:00:00'), unitId: 'top', ansi: '\u001b[H\u001b[2Jtop - 10:00:00' },
    { ...line('b', 'load average: 0.10'), unitId: 'top', ansi: 'load average: 0.10' },
    { ...line('c', 'top - 10:00:01'), unitId: 'top', ansi: '\u001b[H\u001b[2Jtop - 10:00:01' },
    { ...line('d', 'load average: 0.20'), unitId: 'top', ansi: 'load average: 0.20' },
  ])[0]
  const text = unitPlainText(unit)
  assert.match(text, /top - 10:00:01/)
  assert.match(text, /load average: 0\.20/)
  assert.doesNotMatch(text, /0\.10/)
})

test('legacy v2 settings are copied forward without overwriting v3 (#43)', async () => {
  const store = new Map([
    ['debuginssh.v2.theme', '"light"'],
    ['debuginssh.v2.fontSize', '16'],
    ['debuginssh.v3.fontSize', '13'],
  ])
  const mock = {
    get length() {
      return store.size
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null
    },
    getItem(key: string) {
      return store.get(key) ?? null
    },
    setItem(key: string, value: string) {
      store.set(key, value)
    },
  }
  const previous = (globalThis as { localStorage?: unknown }).localStorage
  ;(globalThis as { localStorage?: unknown }).localStorage = mock
  try {
    const { migrateLegacyStorage } = await import('../src/storage.ts')
    migrateLegacyStorage()
    assert.equal(store.get('debuginssh.v3.theme'), '"light"')
    assert.equal(store.get('debuginssh.v3.fontSize'), '13')
  } finally {
    ;(globalThis as { localStorage?: unknown }).localStorage = previous
  }
})

test('text search can keep a whole matching unit or only its matching rows (#46)', () => {
  const rows = [
    { ...line('a1', 'df -h'), source: 'prompt', unitId: 'u1', unitCommand: 'df -h' },
    line('a2', 'Filesystem Size', { unitId: 'u1' }),
    line('a3', 'ERROR disk full', { unitId: 'u1', level: 'ERROR' }),
    { ...line('b1', 'uptime'), source: 'prompt', unitId: 'u2', unitCommand: 'uptime' },
    line('b2', 'load average: 0.10', { unitId: 'u2' }),
  ]
  const levels = new Set(['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR'])
  const regex = /error/i
  const body = (entries) => entries.filter((entry) => entry.unitCommand === undefined).map((entry) => entry.id)
  const context = filterTerminalLines(rows, { query: 'error', regex, levels, onlyMatching: false })
  /* The hit keeps its own unit intact, but the unrelated unit is filtered. */
  assert.deepEqual(body(context), ['a2', 'a3'])
  const only = filterTerminalLines(rows, { query: 'error', regex, levels, onlyMatching: true })
  assert.deepEqual(body(only), ['a3'])
  const commandHit = filterTerminalLines(rows, { query: 'uptime', regex: /uptime/i, levels, onlyMatching: false })
  assert.deepEqual(body(commandHit), ['b2'])
})

test('beautify parses full HTML documents and inline SVG safely (#55)', () => {
  const source =
    '<html><head><style>body{display:none}.card{color:#f66;position:fixed;background:url(x)}</style></head>' +
    '<body><div class="card" onclick="x()">df -h</div>' +
    '<svg viewBox="0 0 20 10" onload="x()"><defs><linearGradient id="g" gradientUnits="userSpaceOnUse">' +
    '<stop offset="0" stop-color="#fff"/></linearGradient></defs>' +
    '<rect x="0" y="0" width="20" height="10" fill="url(#g)"/>' +
    '<text x="2" y="8">df -h</text><script>alert(1)</script></svg></body></html>'
  const safe = sanitizeBeautifiedHtml(source)
  assert.doesNotMatch(safe.html, /<html|<body|<head|onload|onclick|<script|position:|url\(x\)/i)
  assert.match(safe.html, /<svg viewBox="0 0 20 10">/)
  assert.match(safe.html, /<rect x="0" y="0" width="20" height="10" fill="url\(#bh-g\)"><\/rect>/)
  assert.match(safe.html, /id="bh-g"/)
  assert.match(safe.html, /<text x="2" y="8">df -h<\/text>/)
  assert.match(safe.html, /<style>\.beautified-html \.card \{ color: #f66; \}<\/style>/)
  assert.match(safe.text, /df -h/)
  assert.doesNotMatch(safe.text, /alert|display:none/)
  const kept = validateBeautifiedHtml(source, 'df -h')
  assert.equal(kept.ok, true)
})

test('beautify keeps SVG ids local and drops dangerous SVG attributes (#55)', () => {
  const safe = sanitizeBeautifiedHtml(
    '<svg viewBox="0 0 4 4"><path d="M0 0 L4 4" stroke="#0f0" stroke-width="1" ' +
      'clip-path="url(https://evil.example/x)" style="position:fixed"/>' +
      '<use href="https://evil.example/x"/><foreignObject><div>bad</div></foreignObject></svg>',
  )
  assert.match(safe.html, /<path d="M0 0 L4 4" stroke="#0f0" stroke-width="1"><\/path>/)
  assert.doesNotMatch(safe.html, /evil|use|foreignObject|position/i)
})

test('local shell probe waits for the prompt before writing the marker (#56)', async () => {
  const { probeLocalShell } = await import('../src/features.ts')
  let clock = 0
  let reads = 0
  let wroteBeforePrompt = false
  const writes = []
  const closes = []
  const backend = {
    open: async () => ({ shell: 'pwsh.exe' }),
    read: async () => {
      clock += 5
      reads += 1
      if (reads <= 3) return { seq: 0, rev: 0, lines: [], tail: '', closed: false }
      if (writes.length === 0) return { seq: 0, rev: 1, lines: [], tail: 'PS C:\\> ', closed: false }
      return { seq: 1, rev: 2, lines: ['echo PTY_OK', 'PTY_OK'], tail: 'PS C:\\> ', closed: false }
    },
    write: async (data) => {
      if (!reads || reads <= 3) wroteBeforePrompt = true
      writes.push(data)
    },
    close: async () => closes.push(1),
  }
  const result = await probeLocalShell(backend, {
    outputTimeoutMs: 100,
    answerTimeoutMs: 100,
    now: () => clock,
    pause: async () => undefined,
    clean: (text) => text.trim(),
  })
  assert.equal(result.ready, true)
  assert.equal(result.reason, 'ready')
  assert.equal(result.shell, 'pwsh.exe')
  assert.equal(wroteBeforePrompt, false)
  assert.deepEqual(writes, ['echo PTY_OK\r'])
  assert.equal(closes.length, 0)
})

test('local shell probe falls back for a silent shell and retries a mute one (#56)', async () => {
  const { probeLocalShell } = await import('../src/features.ts')
  let clock = 0
  const silent = {
    open: async () => ({ shell: 'broken' }),
    read: async () => {
      clock += 5
      return { seq: 0, rev: 0, lines: [], tail: '', closed: false }
    },
    write: async () => undefined,
    close: async () => undefined,
  }
  const silentResult = await probeLocalShell(silent, {
    outputTimeoutMs: 30,
    answerTimeoutMs: 30,
    attempts: 2,
    now: () => clock,
    pause: async () => undefined,
    clean: (text) => text.trim(),
  })
  assert.equal(silentResult.ready, false)
  assert.equal(silentResult.reason, 'silent')
  assert.equal(silentResult.attempts, 2)

  clock = 0
  let opened = 0
  let closed = 0
  const mute = {
    open: async () => {
      opened += 1
      return { shell: 'mute' }
    },
    read: async () => {
      clock += 5
      return { seq: 1, rev: 1, lines: ['PS> '], tail: 'PS> ', closed: false }
    },
    write: async () => undefined,
    close: async () => {
      closed += 1
    },
  }
  const muteResult = await probeLocalShell(mute, {
    outputTimeoutMs: 30,
    answerTimeoutMs: 30,
    attempts: 2,
    now: () => clock,
    pause: async () => undefined,
    clean: (text) => text.trim(),
  })
  assert.equal(muteResult.ready, false)
  assert.equal(muteResult.reason, 'unresponsive')
  assert.equal(opened, 2)
  assert.equal(closed, 2)
})

test('beautify decodes model entities once instead of showing them (#55)', () => {
  const safe = sanitizeBeautifiedHtml('<div>printf &#x27;alpha&#x27; &amp; &#x3c;tag&#x3e;</div>')
  assert.match(safe.html, /printf &#39;alpha&#39; &amp; &lt;tag&gt;/)
  assert.equal(safe.text, "printf 'alpha' & <tag>")
})
