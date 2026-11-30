/*
 * Browser check for the Telnet path: a Telnet card must open the terminal
 * without an SSH credential dialog, negotiate with the server, and let the
 * login prompt be answered like a normal terminal.
 */
import fs from 'node:fs'
import net from 'node:net'

const CDP = process.argv[2] || 'http://127.0.0.1:36475'
const APP = process.argv[3] || 'http://127.0.0.1:17899/'
const OUT = process.argv[4] || '../checks/issues-telnet.png'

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
  const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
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
  checks.push({ name, pass })
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

const server = net.createServer((socket) => {
  socket.write(Buffer.from([255, 251, 24, 255, 251, 31]))
  socket.write('MockTelnet login: ')
  socket.on('data', (chunk) => {
    if (chunk.includes(Buffer.from('root'))) {
      socket.write('welcome root\r\n$ ')
    }
  })
})
await new Promise((resolve) => server.listen(12324, '127.0.0.1', resolve))

await call('Page.enable')
await call('Runtime.enable')
const connection = {
  id: 'c-telnet-test',
  name: '旧交换机',
  host: '127.0.0.1',
  port: 12324,
  username: '',
  type: 'Telnet',
  group: '测试',
  note: '',
  remotePath: '~',
  auth: 'password',
  status: 'idle',
  color: '#f59e0b',
}
await evaluate(`localStorage.setItem('debuginssh.v3.connections', ${JSON.stringify(JSON.stringify([connection]))}); location.reload(); true`)
await sleep(1200)

await evaluate(`document.querySelector('.topnav-item[title="连接管理"]').click(); true`)
await sleep(400)
await evaluate(`document.querySelector('.conn-card .conn-connect').click(); true`)
await sleep(1800)
check(
  'Telnet opens without an SSH credential dialog',
  (await evaluate(`document.querySelector('.conn-sheet') === null`)) === true,
)
const login = await waitFor(
  `Array.from(document.querySelectorAll('.log-msg')).some((n) => n.textContent.includes('MockTelnet login:'))`,
  8000,
)
check('Telnet server prompt arrives in the log', login)
const noIac = !(await evaluate(
  `Array.from(document.querySelectorAll('.log-msg')).map((n) => n.textContent).join('').includes('ÿ')`,
))
check('Telnet negotiation bytes never reach the log', noIac)

await evaluate(`(() => {
  const input = document.querySelector('.command-input input');
  input.focus();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, 'root');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
  return true;
})()`)
const replied = await waitFor(
  `Array.from(document.querySelectorAll('.log-msg')).some((n) => n.textContent.includes('welcome root'))`,
  8000,
)
check('typing the Telnet login works like a terminal', replied)
const tab = await evaluate(`document.querySelector('.tab-status')?.className || ''`)
check('the Telnet tab reports an online session', tab.includes('online'), tab)

const shot = await call('Page.captureScreenshot', { format: 'png' })
fs.writeFileSync(OUT, Buffer.from(shot.data, 'base64'))
server.close()
ws.close()
const failed = checks.filter((c) => !c.pass)
console.log(`\n${checks.length - failed.length}/${checks.length} Telnet browser checks passed`)
if (failed.length) process.exitCode = 1
