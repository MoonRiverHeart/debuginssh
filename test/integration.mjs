/*
 * End-to-end checks for the local companion. Run with the updated bridge on a
 * spare port and a local sshd:
 *   node test/integration.mjs http://127.0.0.1:17899
 */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const BASE = process.argv[2] || 'http://127.0.0.1:17899'
const KEY = process.argv[3] || path.resolve('.tools/id_ed25519')

async function api(route, body) {
  const response = await fetch(`${BASE}/api/${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok || payload?.error) {
    throw new Error(`${route}: ${payload?.error || response.status}`)
  }
  return payload
}

async function readUntil(id, needle, route = 'shell/read', timeout = 6000) {
  let seq = 0
  let rev = 0
  let text = ''
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const chunk = await api(route, { id, seq, rev, timeout: 1200 })
    seq = chunk.seq
    rev = chunk.rev
    text += `\n${chunk.lines.join('\n')}\n${chunk.tail}`
    if (text.includes(needle)) return text
    if (chunk.closed) break
  }
  throw new Error(`did not see ${needle} for ${id}: ${text.slice(-800)}`)
}

const results = []
function ok(name, detail = '') {
  results.push(`PASS ${name}${detail ? ` — ${detail}` : ''}`)
  console.log(results.at(-1))
}

const health = await fetch(`${BASE}/api/health`).then((r) => r.json())
assert.equal(health.localShell, true)
assert.equal(health.telnet, true)
ok('health advertises local shell and telnet')

const input = {
  id: 'it-ssh',
  host: '127.0.0.1',
  port: 22,
  username: os.userInfo().username,
  auth: { kind: 'key', keyPath: KEY },
}
const info = await api('connect', { input })
assert.ok(info.home)
ok('SSH connect', `home=${info.home}`)
assert.equal((await api('session/state', { id: input.id })).connected, true)

await api('shell/open', { id: input.id, cols: 120, rows: 32 })
const prompt = await readUntil(input.id, '➜', 'shell/read')
ok('SSH PTY opens', prompt.trim().split('\n').at(-1)?.slice(0, 60))

await api('shell/write', { id: input.id, data: "printf 'ssh-pty-ok\\n'\r" })
await readUntil(input.id, 'ssh-pty-ok')
ok('SSH PTY runs a command')

const listing = await api('list', { id: input.id, path: '~' })
assert.ok(Array.isArray(listing.entries))
ok('SFTP list', `${listing.entries.length} entries at ${listing.path}`)

const uploadSource = path.resolve('.tmp', `debuginssh-${Date.now()}.txt`)
await fs.writeFile(uploadSource, 'transfer-round-trip\n')
const remote = `/tmp/debuginssh-${Date.now()}.txt`
const uploaded = await api('upload', { id: input.id, localPath: uploadSource, remotePath: remote })
assert.ok(uploaded > 0)
const downloadTarget = path.resolve('.tmp', `debuginssh-${Date.now()}-down.txt`)
const downloaded = await api('download', {
  id: input.id,
  remotePath: remote,
  localPath: downloadTarget,
})
assert.equal(await fs.readFile(downloadTarget, 'utf8'), 'transfer-round-trip\n')
assert.ok(downloaded > 0)
await api('delete', { id: input.id, path: remote })
ok('SFTP upload/download/delete round trip', `${uploaded} bytes`)

const localId = 'it-local'
const localShell = await api('local/shell/open', { id: localId, cols: 120, rows: 32 })
assert.equal(localShell.ok, true)
await new Promise((resolve) => setTimeout(resolve, 500))
await api('local/shell/write', { id: localId, data: "printf 'local-shell-ok\\n'\r" })
await readUntil(localId, 'local-shell-ok', 'local/shell/read')
ok('local shell runs a command', localShell.shell || '')
await api('local/shell/close', { id: localId })

/* A tiny Telnet server: negotiates, asks for a login, then echoes a line. */
const telnetServer = net.createServer((socket) => {
  socket.write(Buffer.from([255, 251, 24, 255, 251, 31]))
  socket.write('MockTelnet login: ')
  let buffer = ''
  socket.on('data', (chunk) => {
    // Drop the client's IAC negotiation from the mock's own input.
    const raw = chunk.toString('latin1')
    for (let i = 0; i < raw.length; i += 1) {
      const code = raw.charCodeAt(i)
      if (code === 255) {
        i += 2
        continue
      }
      if (code === 13 || code === 10 || code >= 32) buffer += raw[i]
    }
    if (buffer.includes('root') && !buffer.includes('welcome')) {
      socket.write('welcome root\r\n$ ')
      buffer = 'welcome'
    }
  })
})
await new Promise((resolve) => telnetServer.listen(12323, '127.0.0.1', resolve))
const telnetId = 'it-telnet'
await api('telnet/open', { id: telnetId, host: '127.0.0.1', port: 12323, cols: 100, rows: 30 })
await readUntil(telnetId, 'login:', 'telnet/read')
await api('telnet/write', { id: telnetId, data: 'root\r' })
const telnetText = await readUntil(telnetId, 'welcome root', 'telnet/read')
assert.ok(!telnetText.includes('\u00ff'), 'IAC bytes must not reach the log')
assert.equal((await api('telnet/state', { id: telnetId })).connected, true)
ok('Telnet negotiation and login', 'IAC stripped')
await api('telnet/close', { id: telnetId })
telnetServer.close()

await api('disconnect', { id: input.id })
const after = await api('session/state', { id: input.id })
assert.equal(after.connected, false)
ok('disconnect flips session state to disconnected')

await fs.unlink(uploadSource).catch(() => {})
await fs.unlink(downloadTarget).catch(() => {})
console.log(`\n${results.length} checks passed`)

/* Simulate a NAT/server dropping the idle SSH TCP connection: an in-process
   proxy between the companion and sshd whose sockets we cut after listing.
   The next SFTP action must rebuild the session instead of saying "Unable to
   startup channel". */
const proxySockets = new Set()
const proxy = net.createServer((client) => {
  const upstream = net.connect(22, '127.0.0.1')
  proxySockets.add(client)
  proxySockets.add(upstream)
  client.pipe(upstream).pipe(client)
  client.on('close', () => proxySockets.delete(client))
  upstream.on('close', () => proxySockets.delete(upstream))
  client.on('error', () => {})
  upstream.on('error', () => {})
})
await new Promise((resolve) => proxy.listen(2299, '127.0.0.1', resolve))
const idleInput = {
  id: 'it-idle',
  host: '127.0.0.1',
  port: 2299,
  username: os.userInfo().username,
  auth: { kind: 'key', keyPath: KEY },
}
await api('connect', { input: idleInput })
await api('list', { id: idleInput.id, path: '~' })
for (const socket of proxySockets) socket.destroy()
proxySockets.clear()
let disconnected = false
for (let i = 0; i < 30 && !disconnected; i += 1) {
  await new Promise((resolve) => setTimeout(resolve, 150))
  disconnected = !(await api('session/state', { id: idleInput.id })).connected
}
assert.equal(disconnected, true, 'proxy cut should be noticed')
const revived = await api('list', { id: idleInput.id, path: '~' })
assert.ok(revived.entries.length > 0)
ok('SFTP recovers after an idle TCP drop', `${revived.entries.length} entries`)
await api('disconnect', { id: idleInput.id })
proxy.close()
console.log(`\n${results.length} checks passed in total`)
