/*
 * Browser-level checks for the reported issues, driven over CDP against the
 * already-open page. It runs its own TCP proxy so it can drop the SSH socket
 * at will, then checks the status dot and the double-click reconnect.
 */
import fs from 'node:fs'
import net from 'node:net'

const CDP = process.argv[2] || 'http://127.0.0.1:36475'
const APP = process.argv[3] || 'http://127.0.0.1:17899/'
const OUT = process.argv[4] || '../checks/issues-browser.png'

const targets = await (await fetch(`${CDP}/json/list`)).json()
let page = targets.find((t) => t.type === 'page' && t.url.startsWith('http://127.0.0.1:17899'))
if (!page) page = targets.find((t) => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let nextId = 0
const pending = new Map()
ws.onmessage = (event) => {
  const message = JSON.parse(event.data)
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message)
    pending.delete(message.id)
  }
}
await new Promise((resolve) => (ws.onopen = resolve))
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId
    pending.set(id, (message) =>
      message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result),
    )
    ws.send(JSON.stringify({ id, method, params }))
  })
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function evaluate(expression) {
  const result = await call('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text)
  return result.result.value
}
async function waitFor(expression, timeout = 8000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await evaluate(expression)) return true
    await sleep(200)
  }
  return false
}
const checks = []
function check(name, pass, detail = '') {
  checks.push({ name, pass, detail })
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

await call('Page.enable')
await call('Runtime.enable')

/* A proxy that can be cut without touching sshd. */
const sockets = new Set()
const proxy = net.createServer((client) => {
  const upstream = net.connect(22, '127.0.0.1')
  sockets.add(client)
  sockets.add(upstream)
  client.pipe(upstream).pipe(client)
  client.on('error', () => {})
  upstream.on('error', () => {})
})
await new Promise((resolve) => proxy.listen(2299, '127.0.0.1', resolve))

const connection = {
  id: 'c-issue-test',
  name: '本机 SSH',
  host: '127.0.0.1',
  port: 2299,
  username: 'xiaoshunzhi',
  type: 'SSH/SFTP',
  group: '测试',
  note: '',
  remotePath: '~',
  auth: 'key',
  keyPath: '~/.ssh/id_ed25519',
  status: 'idle',
  color: '#34d399',
}
await evaluate(`localStorage.setItem('debuginssh.v3.connections', ${JSON.stringify(JSON.stringify([connection]))}); location.reload(); true`)
await sleep(1200)

await evaluate(`document.querySelector('.topnav-item[title="连接管理"]').click(); true`)
await sleep(400)
await evaluate(`document.querySelector('.conn-card .conn-connect').click(); true`)
await sleep(500)
await evaluate(`document.querySelector('.conn-sheet-foot .btn-primary').click(); true`)
await waitFor(`document.querySelector('.tab-status') !== null`, 8000)
await sleep(2500)

const tabClass = await evaluate(`document.querySelector('.tab-status')?.className || ''`)
check('session connects and the tab dot is green', tabClass.includes('online'), tabClass)

const logs = await evaluate(`document.querySelector('.log-msg')?.textContent || ''`)
check('first log line is the connection banner', logs.includes('已连接到'), logs.slice(0, 40))

const prompt = await evaluate(
  `Array.from(document.querySelectorAll('.log-msg')).map((n) => n.textContent).filter((t) => t.includes('➜')).join('\\n')`,
)
check(
  'oh-my-zsh prompt is rendered once, without % or glued redraws',
  prompt.includes('➜') && !prompt.includes('%') && !prompt.includes('lls'),
  JSON.stringify(prompt.slice(0, 80)),
)

/* Type a command and press Enter through the real input. */
await evaluate(`(() => {
  const input = document.querySelector('.command-input input');
  input.focus();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, 'echo browser-ok');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`)
await sleep(200)
await evaluate(`(() => {
  const input = document.querySelector('.command-input input');
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
  return true;
})()`)
await sleep(1500)
const output = await evaluate(
  `Array.from(document.querySelectorAll('.log-msg')).map((n) => n.textContent).join('\\n')`,
)
check('command runs over the live PTY', output.includes('browser-ok'), output.includes('browser-ok') ? '' : output.slice(-120))

/* ↑ should put the just-run command back into the input. */
await evaluate(`(() => {
  const input = document.querySelector('.command-input input');
  input.focus();
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', code: 'ArrowUp', bubbles: true }));
  return true;
})()`)
await sleep(300)
const recalled = await evaluate(`document.querySelector('.command-input input').value`)
check('↑ recalls the previous command', recalled === 'echo browser-ok', recalled)

/* Cut every proxied socket: the app must notice and stop showing green. */
for (const socket of sockets) socket.destroy()
sockets.clear()
const noticed = await waitFor(`document.querySelector('.tab-status')?.className.includes('closed')`, 10000)
check('a dropped session turns the tab dot off', noticed, await evaluate(`document.querySelector('.tab-status')?.className || ''`))
const bar = await waitFor(`document.querySelector('.term-reconnect-bar') !== null`, 3000)
check('a closed session offers an explicit reconnect', bar)

/* Double-click the closed tab: it must reconnect in place. */
await evaluate(`document.querySelector('.tab.active').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); true`)
const reconnected = await waitFor(`document.querySelector('.tab-status')?.className.includes('online')`, 12000)
check('double-clicking the closed tab reconnects it', reconnected, await evaluate(`document.querySelector('.tab-status')?.className || ''`))

const shot = await call('Page.captureScreenshot', { format: 'png' })
fs.writeFileSync(OUT, Buffer.from(shot.data, 'base64'))
console.log(`screenshot: ${OUT}`)

proxy.close()
ws.close()
const failed = checks.filter((c) => !c.pass)
console.log(`\n${checks.length - failed.length}/${checks.length} browser checks passed`)
if (failed.length) process.exitCode = 1
