#!/usr/bin/env node
/*
 * DebugInSSH local companion
 * --------------------------
 * A browser cannot open a raw TCP/SSH connection. This tiny local service
 * does it for the web app: it serves the built site on 127.0.0.1 and exposes
 * the same connect / exec / sftp actions the desktop build uses.
 *
 * Start it with:   npm run app
 * Or headless:     node bridge/server.mjs --no-open
 *
 * It binds to loopback only. Credentials are kept in memory for the life of
 * the process and are never written to disk.
 */

import http from 'node:http'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import net from 'node:net'
import { spawn, exec as execChild } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import ssh2 from 'ssh2'

const { Client } = ssh2
const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.resolve(HERE, '..', 'dist')
const APP_VERSION = '1.0.3'
const MAX_BODY = 1024 * 1024
const MAX_OUTPUT = 8 * 1024 * 1024
const EXEC_TIMEOUT_MS = 120_000
/* validate_remote_exec_command (0x2856310): trim, refuse empty input, accept
   at most 0x10000 bytes. The original returns the trimmed command. */
const REMOTE_COMMAND_MAX_BYTES = 65_536
const REMOTE_COMMAND_EMPTY_ERROR = 'Remote command must not be empty'
const REMOTE_COMMAND_TOO_LONG_ERROR = 'Remote command exceeds the 64 KiB limit'

function validateRemoteCommand(raw) {
  const value = String(raw ?? '').trim()
  const bytes = Buffer.byteLength(value, 'utf8')
  if (bytes === 0) return { ok: false, value, bytes, error: REMOTE_COMMAND_EMPTY_ERROR }
  if (bytes > REMOTE_COMMAND_MAX_BYTES) {
    return { ok: false, value, bytes, error: REMOTE_COMMAND_TOO_LONG_ERROR }
  }
  return { ok: true, value, bytes }
}

const sessions = new Map()
const shells = new Map()
const localShells = new Map()
const telnetChannels = new Map()
/* Native terminal flow control (app/MECHANICS.md §25):
   OutputQueue::enqueue (0x28374d0) grows one batch while it stays below
   0x4001 bytes, refuses a ninth batch for one tab (cmp rbx, 7) and a 128th
   batch for the whole queue (cmp [rsp+0x10], 0x7f). A tab therefore has
   at most 8 × 16 KiB = 128 KiB of undisplayed output. The saturated-queue
   warning is throttled to once every 30 s (0x212fa50, cmp rax, 0x1d). */
const TERMINAL_OUTPUT_BATCH_BYTES = 16 * 1024
const TERMINAL_OUTPUT_MAX_BATCHES_PER_TAB = 8
const MAX_SHELL_BYTES = TERMINAL_OUTPUT_BATCH_BYTES * TERMINAL_OUTPUT_MAX_BATCHES_PER_TAB
const TERMINAL_OUTPUT_WARN_MS = 30_000
const MAX_SHELL_LINES = 5000
const SHELL_POLL_MS = 20_000

/* ------------------------------------------------------------------ */
/* text decoding                                                       */
/* ------------------------------------------------------------------ */

/* Command output arrives as raw bytes. Linux hosts speak UTF-8, but Chinese
   Windows hosts (cmd.exe / ipconfig / PowerShell host programs) speak
   GBK/CP936, so a plain UTF-8 conversion turns every Chinese label into
   mojibake. Decode by trying strict UTF-8 first and falling back to GB18030
   (a superset of GBK) when the bytes are not valid UTF-8. */
const UTF8_STRICT = new TextDecoder('utf-8', { fatal: true })
let GB18030 = null
try {
  GB18030 = new TextDecoder('gb18030')
} catch {
  /* very old Node builds ship without full ICU; UTF-8 remains the fallback */
}

function decodeOutputBytes(value) {
  if (!value || value.length === 0) return ''
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value)
  try {
    return UTF8_STRICT.decode(bytes)
  } catch {
    /* A Windows host can mix encodings in one session: cmd.exe's own messages
       are UTF-8 while legacy tools such as ipconfig print in GBK. Decode line
       by line so the readable half is not turned into mojibake. A newline is
       never part of a multi-byte sequence in either encoding. */
    const decoder = GB18030 || new TextDecoder('utf-8')
    let out = ''
    let start = 0
    for (let index = 0; index <= bytes.length; index += 1) {
      if (index === bytes.length || bytes[index] === 0x0a) {
        const line = bytes.subarray(start, index)
        try {
          out += UTF8_STRICT.decode(line)
        } catch {
          out += decoder.decode(line)
        }
        if (index < bytes.length) out += '\n'
        start = index + 1
      }
    }
    return out
  }
}

/* Only loopback pages and the published GitHub Pages site may call the API.
   Extra origins can be added with DEBUGINSSH_ORIGINS=a,b. */
const EXTRA_ORIGINS = (process.env.DEBUGINSSH_ORIGINS || '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)

function originAllowed(origin) {
  if (!origin) return true
  if (EXTRA_ORIGINS.includes(origin)) return true
  if (origin === 'https://moonriverheart.github.io') return true
  return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(origin)
}

function hostAllowed(host) {
  if (!host) return false
  const name = host.split(':')[0].replace(/^\[|\]$/g, '')
  return name === '127.0.0.1' || name === 'localhost' || name === '::1'
}

/* ------------------------------------------------------------------ */
/* small helpers                                                       */
/* ------------------------------------------------------------------ */

function expandHome(value) {
  if (!value) return os.homedir()
  if (value === '~') return os.homedir()
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return path.join(os.homedir(), value.slice(2))
  }
  return value
}

function json(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

function fail(res, error) {
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : '操作失败'
  json(res, 400, { error: message })
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new Error('请求内容过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!chunks.length) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new Error('请求格式不是有效 JSON'))
      }
    })
    req.on('error', reject)
  })
}

function permissionString(mode, kind) {
  const type = kind === 'dir' ? 'd' : kind === 'link' ? 'l' : '-'
  const bits = ['r', 'w', 'x', 'r', 'w', 'x', 'r', 'w', 'x']
  let out = type
  for (let i = 0; i < 9; i += 1) {
    out += mode & (1 << (8 - i)) ? bits[i] : '-'
  }
  return out
}

function sha256Fingerprint(key) {
  const hash = crypto.createHash('sha256').update(key).digest('base64').replace(/=+$/, '')
  return `SHA256:${hash}`
}

function normalizeRemotePath(value, home) {
  if (!value || value === '~') return home || '/'
  if (value.startsWith('~/')) return `${home || ''}/${value.slice(2)}`.replace(/\/+/g, '/')
  return value
}

function joinRemote(base, name) {
  if (base.endsWith('/')) return `${base}${name}`
  return `${base}/${name}`
}

/* ------------------------------------------------------------------ */
/* SSH sessions                                                        */
/* ------------------------------------------------------------------ */

function connectSsh(input) {
  return new Promise((resolve, reject) => {
    const client = new Client()
    let fingerprint = ''
    let settled = false
    const started = Date.now()
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      client.end()
      reject(new Error('连接超时：服务器没有在 20 秒内响应'))
    }, 20_000)

    client.on('keyboard-interactive', (_name, _instruction, _lang, prompts, finish) => {
      if (input.auth?.kind !== 'password') return finish([])
      finish(prompts.map(() => input.auth.password))
    })

    client.on('ready', async () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        const probe = await runRemoteCommand(
          client,
          'printf "%s\\n" "$HOME"; uname -sr 2>/dev/null || true',
          8_000,
        )
        const lines = probe.stdout.split('\n').map((line) => line.trim()).filter(Boolean)
        const home = lines[0]?.startsWith('/') ? lines[0] : '/'
        const banner = lines.slice(1).join(' ').trim() || 'SSH'
        resolve({
          client,
          info: {
            fingerprint: fingerprint || 'SHA256:未知',
            banner,
            latency_ms: Date.now() - started,
            home,
          },
        })
      } catch {
        resolve({
          client,
          info: {
            fingerprint: fingerprint || 'SHA256:未知',
            banner: 'SSH',
            latency_ms: Date.now() - started,
            home: '/',
          },
        })
      }
    })

    client.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new Error(`SSH 连接失败：${error.message}`))
    })

    const config = {
      host: input.host,
      port: Number(input.port) || 22,
      username: input.username,
      readyTimeout: 20_000,
      keepaliveInterval: 30_000,
      keepaliveCountMax: 3,
      hostVerifier: (key) => {
        fingerprint = sha256Fingerprint(key)
        return true
      },
    }

    try {
      if (input.auth?.kind === 'password') {
        config.password = input.auth.password
        config.tryKeyboard = true
      } else if (input.auth?.kind === 'key') {
        const keyPath = expandHome(input.auth.keyPath || '~/.ssh/id_ed25519')
        config.privateKey = fs.readFileSync(keyPath)
        if (input.auth.passphrase) config.passphrase = input.auth.passphrase
      } else if (input.auth?.kind === 'agent') {
        const agent = process.env.SSH_AUTH_SOCK
        if (process.platform === 'win32') config.agent = agent || 'pageant'
        else if (agent) config.agent = agent
        else throw new Error('没有找到 SSH Agent：请确认 ssh-agent 正在运行')
      } else {
        throw new Error('缺少认证信息')
      }
      client.connect(config)
    } catch (error) {
      settled = true
      clearTimeout(timer)
      client.end()
      reject(error)
    }
  })
}

function runRemoteCommand(client, command, timeoutMs = EXEC_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const stdoutChunks = []
    const stderrChunks = []
    let stdoutBytes = 0
    let stderrBytes = 0
    let exited = false
    const timer = setTimeout(() => {
      if (exited) return
      exited = true
      reject(new Error(`命令执行超时（${Math.round(timeoutMs / 1000)} 秒）`))
    }, timeoutMs)

    client.exec(command, (error, stream) => {
      if (error) {
        clearTimeout(timer)
        reject(new Error(`无法执行命令：${error.message}`))
        return
      }
      stream.on('data', (chunk) => {
        if (stdoutBytes >= MAX_OUTPUT) return
        stdoutChunks.push(chunk)
        stdoutBytes += chunk.length
      })
      stream.stderr.on('data', (chunk) => {
        if (stderrBytes >= MAX_OUTPUT) return
        stderrChunks.push(chunk)
        stderrBytes += chunk.length
      })
      stream.on('close', (code) => {
        if (exited) return
        exited = true
        clearTimeout(timer)
        resolve({
          stdout: decodeOutputBytes(Buffer.concat(stdoutChunks)),
          stderr: decodeOutputBytes(Buffer.concat(stderrChunks)),
          exit_code: typeof code === 'number' ? code : 0,
          duration_ms: Date.now() - started,
        })
      })
      stream.on('error', (streamError) => {
        if (exited) return
        exited = true
        clearTimeout(timer)
        reject(new Error(`命令执行失败：${streamError.message}`))
      })
    })
  })
}

/* ------------------------------------------------------------------ */
/* interactive shell                                                   */
/* ------------------------------------------------------------------ */

/* A command run with `exec` gets no terminal: programs that ask a question
   (`xmake`, `cmd`, `python`, an installer's y/n) wait forever because their
   stdin is not attached to anything, and their output is only delivered when
   the channel closes. A real shell opened over a PTY keeps stdin, stdout and
   stderr connected for the whole session, so interactive programs work and
   their output streams line by line. */

function shellTail(shell) {
  if (!shell.partial.length) return ''
  /* Keep the raw prefix: a carriage-return redraw is only meaningful together
     with the text it overwrites. The renderer replays it; cutting at the last
     \r would lose the beginning of the visible line. */
  const text = decodeOutputBytes(shell.partial).replace(/\u0000/g, '')
  return text.slice(-4000)
}

function notifyShell(shell) {
  const waiters = shell.waiters.splice(0)
  for (const wake of waiters) wake()
}

function shellDropNotice(bytes) {
  return `[FileTerm: local terminal output dropped ${bytes} bytes while the renderer was busy]`
}

const TERMINAL_OUTPUT_RESYNC_NOTICE =
  '[FileTerm: dropped output may include alternate screen transitions; terminal state may be inconsistent \u2014 run `reset` or Ctrl+L to resync]'

const ALT_SCREEN_TRANSITION = /\x1b\[\?(?:1049|1047|47)[hl]/

/* Keep the newest output within the native 128 KiB tab budget. When lines are
   discarded, remember how many bytes went and append the original's notice;
   the notice itself is throttled to 30 s, and an alternate-screen switch in the
   dropped range adds the resync hint. The marker is appended after the newest
   line so a poll that is already in flight still delivers it. */
function capShell(shell) {
  shell.pendingNotices ??= []
  let bytes = 0
  let start = shell.lines.length
  for (let index = shell.lines.length - 1; index >= 0; index -= 1) {
    const size = shell.lines[index].length + 1
    if (bytes + size > MAX_SHELL_BYTES) break
    bytes += size
    start = index
  }
  start = Math.max(start, shell.lines.length - MAX_SHELL_LINES)
  /* One line larger than the budget is still kept, so the terminal never goes
     blank because of one oversized paste. */
  if (start >= shell.lines.length && shell.lines.length > 0) {
    start = shell.lines.length - 1
  }
  if (start <= 0) return
  const dropped = shell.lines.splice(0, start)
  shell.base += start
  let droppedBytes = 0
  let alternate = false
  for (const line of dropped) {
    droppedBytes += line.length + 1
    if (!alternate && ALT_SCREEN_TRANSITION.test(line.toString('latin1'))) alternate = true
  }
  shell.droppedBytes = (shell.droppedBytes || 0) + droppedBytes
  if (alternate) shell.alternateDropped = true
  const now = Date.now()
  const due = now - (shell.lastDropWarn || 0) >= TERMINAL_OUTPUT_WARN_MS
  if (!due && !alternate) {
    /* Still accumulating into a notice the renderer has not seen yet: keep
       its byte count current instead of losing the total. */
    if (shell.pendingNotices.length) {
      shell.pendingNotices[0] = shellDropNotice(shell.droppedBytes)
    }
    return
  }
  /* Notices are delivered with the next snapshot instead of being stored in
     `lines`: a fast burst would push a stored notice past the 128 KiB window
     before the renderer polls, losing exactly the message that explains the
     gap. Replacing the pending list keeps the newest total. */
  const notices = [shellDropNotice(shell.droppedBytes)]
  if (alternate || shell.alternateDropped) notices.push(TERMINAL_OUTPUT_RESYNC_NOTICE)
  shell.pendingNotices = notices
  if (due) {
    console.warn(
      `terminal output queue saturated id=${shell.id} dropped=${shell.droppedBytes} bytes`,
    )
  }
  shell.droppedBytes = 0
  shell.alternateDropped = false
  shell.lastDropWarn = now
}

function feedShell(shell, chunk) {
  if (!chunk || !chunk.length) return
  shell.rev += 1
  let buffer = shell.partial.length ? Buffer.concat([shell.partial, chunk]) : chunk
  let newline = buffer.indexOf(0x0a)
  while (newline >= 0) {
    let line = buffer.subarray(0, newline)
    if (line.length && line[line.length - 1] === 0x0d) line = line.subarray(0, line.length - 1)
    shell.lines.push(Buffer.from(line))
    shell.seq += 1
    buffer = buffer.subarray(newline + 1)
    newline = buffer.indexOf(0x0a)
  }
  shell.partial = Buffer.from(buffer)
  capShell(shell)
  notifyShell(shell)
}

function shellSnapshot(shell, seq) {
  const reset = seq < shell.base
  const start = reset ? 0 : seq - shell.base
  const lines = shell.lines.slice(start).map((line) => decodeOutputBytes(line))
  const notices = shell.pendingNotices.splice(0)
  return {
    seq: shell.seq,
    rev: shell.rev,
    lines: [...lines, ...notices],
    tail: shellTail(shell),
    closed: shell.closed,
    reset,
  }
}

function waitForShell(shell, seq, rev, timeoutMs) {
  if (shell.closed || shell.seq > seq || shell.rev > rev) return Promise.resolve()
  return new Promise((resolve) => {
    let timer = null
    const wake = () => {
      if (timer) clearTimeout(timer)
      resolve()
    }
    timer = setTimeout(() => {
      const index = shell.waiters.indexOf(wake)
      if (index >= 0) shell.waiters.splice(index, 1)
      resolve()
    }, timeoutMs)
    shell.waiters.push(wake)
  })
}

function closeShell(id) {
  const shell = shells.get(id)
  if (!shell) return
  shells.delete(id)
  shell.closed = true
  try {
    shell.stream.close()
  } catch {
    /* already gone */
  }
  notifyShell(shell)
}

function openShell(id, cols, rows) {
  const existing = shells.get(id)
  if (existing && !existing.closed) return Promise.resolve({ ok: true, reused: true })
  const session = sessionFor(id)
  const width = Math.max(20, Math.min(400, Number(cols) || 120))
  const height = Math.max(6, Math.min(200, Number(rows) || 32))
  return new Promise((resolve, reject) => {
    session.client.shell(
      { term: 'xterm-256color', cols: width, rows: height, width: 0, height: 0 },
      (error, stream) => {
        if (error) {
          reject(new Error(`无法打开交互终端：${error.message}`))
          return
        }
        const shell = {
          id,
          stream,
          lines: [],
          base: 0,
          seq: 0,
          rev: 0,
          partial: Buffer.alloc(0),
          closed: false,
          error: null,
          waiters: [],
          droppedBytes: 0,
          alternateDropped: false,
          lastDropWarn: 0,
          pendingNotices: [],
        }
        shells.set(id, shell)
        stream.on('data', (chunk) => feedShell(shell, chunk))
        if (stream.stderr) {
          stream.stderr.on('data', (chunk) => feedShell(shell, chunk))
        }
        stream.on('close', () => {
          if (shell.closed) return
          if (shell.partial.length) {
            shell.lines.push(Buffer.from(shell.partial))
            shell.seq += 1
            shell.partial = Buffer.alloc(0)
            capShell(shell)
          }
          shell.closed = true
          notifyShell(shell)
        })
        stream.on('error', (streamError) => {
          shell.error = streamError.message
          shell.closed = true
          notifyShell(shell)
        })
        resolve({ ok: true, reused: false, cols: width, rows: height })
      },
    )
  })
}

function getSftp(session) {
  if (session.sftp) return Promise.resolve(session.sftp)
  if (session.sftpPending) return session.sftpPending
  session.sftpPending = new Promise((resolve, reject) => {
    session.client.sftp((error, sftp) => {
      session.sftpPending = null
      if (error) {
        reject(new Error(`无法打开 SFTP：${error.message}`))
        return
      }
      session.sftp = sftp
      /* The server (or a NAT/firewall) can close an idle channel without
         closing SSH. A cached dead channel is what makes the next transfer
         fail with “Unable to startup channel”; drop it as soon as it goes. */
      const forget = () => {
        if (session.sftp === sftp) session.sftp = null
      }
      sftp.on?.('close', forget)
      sftp.on?.('error', forget)
      resolve(sftp)
    })
  })
  return session.sftpPending
}

function closeLocalShell(id) {
  const shell = localShells.get(id)
  if (!shell) return
  localShells.delete(id)
  shell.closed = true
  try {
    shell.stream.close()
  } catch {
    /* already gone */
  }
  notifyShell(shell)
}

function findOnPath(names) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean)
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name)
      try {
        fs.accessSync(candidate, fs.constants.X_OK)
        return candidate
      } catch {
        /* try the next candidate */
      }
    }
  }
  return ''
}

/**
 * The local terminal used to run one command at a time with cmd.exe, so typing
 * `powershell` started a redirected PowerShell with no console and its profile
 * failed with “console output doesn't support virtual terminal processing”.
 * Keep one shell process per tab instead, and on Windows start PowerShell
 * directly (pwsh when installed). `-NoProfile` is only for this pipe-based
 * fallback; the native helper runs a real ConPTY and keeps the profile.
 */
function localShellCommand() {
  if (process.platform === 'win32') {
    const explicit = (process.env.DEBUGINSSH_SHELL || '').trim()
    if (explicit) return { command: explicit, args: ['-NoLogo', '-NoProfile'] }
    const pwsh =
      findOnPath(['pwsh.exe', 'pwsh']) ||
      findOnPath(['powershell.exe', 'powershell'])
    if (pwsh) return { command: pwsh, args: ['-NoLogo', '-NoProfile'] }
    return { command: process.env.ComSpec || 'cmd.exe', args: [] }
  }
  const shell = (process.env.DEBUGINSSH_SHELL || process.env.SHELL || '/bin/bash').trim()
  const base = path.basename(shell)
  return { command: shell, args: base === 'bash' || base === 'zsh' ? ['-i'] : [] }
}

/* A real PTY for the Node companion. Without one `ls` sees a pipe and prints
   one name per line (issue #33). Python's `pty` module is part of the standard
   library on macOS and virtually every Linux; Windows keeps the pipe fallback
   (the packaged native helper has ConPTY). fd 3 is the resize control pipe. */
const LOCAL_PTY_SCRIPT = String.raw`
import os, pty, sys, fcntl, termios, struct, select, signal

cols = int(sys.argv[1]); rows = int(sys.argv[2])
cmd = sys.argv[3]; args = sys.argv[4:]
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', rows, cols, 0, 0))
pid = os.fork()
if pid == 0:
    try:
        os.close(master)
        os.setsid()
        fcntl.ioctl(slave, termios.TIOCSCTTY, 0)
        for fd in (0, 1, 2):
            os.dup2(slave, fd)
        os.closerange(3, 256)
        os.execvp(cmd, [cmd] + args)
    finally:
        os._exit(127)
os.close(slave)

def resize(next_rows, next_cols):
    try:
        fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack('HHHH', next_rows, next_cols, 0, 0))
        os.kill(pid, signal.SIGWINCH)
    except OSError:
        pass

def stop(*_args):
    try:
        os.kill(pid, signal.SIGTERM)
    except OSError:
        pass
    os._exit(0)

signal.signal(signal.SIGTERM, stop)
signal.signal(signal.SIGINT, stop)
try:
    os.fstat(3)
    ctrl = 3
except OSError:
    ctrl = None
control = b''
while True:
    read_fds = [0, master]
    if ctrl is not None:
        read_fds.append(ctrl)
    try:
        ready, _, _ = select.select(read_fds, [], [], 1.0)
    except InterruptedError:
        continue
    if 0 in ready:
        data = os.read(0, 65536)
        if not data:
            try:
                os.write(master, b'\x04')
            except OSError:
                pass
        else:
            try:
                os.write(master, data)
            except OSError:
                break
    if ctrl is not None and ctrl in ready:
        chunk = os.read(ctrl, 1024)
        if chunk:
            control += chunk
            while b'\n' in control:
                line, control = control.split(b'\n', 1)
                parts = line.strip().split()
                if len(parts) >= 2 and parts[0].isdigit() and parts[1].isdigit():
                    resize(int(parts[0]), int(parts[1]))
    if master in ready:
        try:
            data = os.read(master, 65536)
        except OSError:
            break
        if not data:
            break
        try:
            os.write(1, data)
        except OSError:
            break
try:
    os.waitpid(pid, 0)
except OSError:
    pass
`

function localPtyPython() {
  if (process.platform === 'win32') return ''
  return findOnPath(['python3', 'python'])
}

function openLocalShell(id, cols, rows) {
  const existing = localShells.get(id)
  if (existing && !existing.closed) return Promise.resolve({ ok: true, reused: true })
  const spec = localShellCommand()
  const width = Math.max(20, Math.min(400, Number(cols) || 120))
  const height = Math.max(6, Math.min(200, Number(rows) || 32))
  const ptyPython = localPtyPython()
  return new Promise((resolve, reject) => {
    let proc
    let settled = false
    try {
      proc = ptyPython
        ? spawn(
            ptyPython,
            ['-c', LOCAL_PTY_SCRIPT, String(width), String(height), spec.command, ...spec.args],
            {
              cwd: os.homedir(),
              env: {
                ...process.env,
                TERM: 'xterm-256color',
                COLORTERM: 'truecolor',
                CLICOLOR: '1',
              },
              windowsHide: true,
              stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
            },
          )
        : spawn(spec.command, spec.args, {
            cwd: os.homedir(),
            env: {
              ...process.env,
              TERM: 'xterm-256color',
              COLORTERM: 'truecolor',
              CLICOLOR: '1',
            },
            windowsHide: true,
            detached: process.platform !== 'win32',
            stdio: ['pipe', 'pipe', 'pipe'],
          })
    } catch (error) {
      reject(new Error(`无法启动本机 Shell：${error.message}`))
      return
    }
    const shell = {
      id,
      stream: {
        write: (data) => {
          if (!shell.closed) proc.stdin.write(data)
        },
        close: () => {
          try {
            proc.kill()
          } catch {
            /* already gone */
          }
        },
        setWindow: (rows, cols) => {
          if (!ptyPython) return
          try {
            const control = proc.stdio[3]
            if (control) control.write(`${Math.max(6, Number(rows) || 32)} ${Math.max(20, Number(cols) || 120)}\n`)
          } catch {
            /* resizing is best effort */
          }
        },
      },
      lines: [],
      base: 0,
      seq: 0,
      rev: 0,
      partial: Buffer.alloc(0),
      closed: false,
      error: null,
      waiters: [],
      shell: path.basename(spec.command),
      droppedBytes: 0,
      alternateDropped: false,
      lastDropWarn: 0,
      pendingNotices: [],
    }
    localShells.set(id, shell)
    proc.stdout.on('data', (chunk) => feedShell(shell, chunk))
    proc.stderr.on('data', (chunk) => feedShell(shell, chunk))
    proc.on('error', (error) => {
      shell.error = error.message
      shell.closed = true
      notifyShell(shell)
    })
    proc.on('exit', () => {
      if (shell.closed) return
      if (shell.partial.length) {
        shell.lines.push(Buffer.from(shell.partial))
        shell.seq += 1
        shell.partial = Buffer.alloc(0)
      }
      shell.closed = true
      notifyShell(shell)
    })
    /* A shell that cannot start fails asynchronously. Report the real reason
       rather than leaving the terminal on “starting…” forever. */
    proc.once('spawn', () => {
      if (settled) return
      settled = true
      resolve({ ok: true, reused: false, cols: width, rows: height, shell: shell.shell })
    })
    proc.once('error', (error) => {
      if (settled) return
      settled = true
      localShells.delete(id)
      reject(new Error(`无法启动本机 Shell：${error.message}`))
    })
  })
}

/* ------------------------------------------------------------------ */
/* Telnet                                                              */
/* ------------------------------------------------------------------ */

const TELNET = { IAC: 255, DONT: 254, DO: 253, WONT: 252, WILL: 251, SB: 250, SE: 240, TTYPE: 24, NAWS: 31 }

function telnetNegotiate(socket, width, height) {
  const bytes = []
  const cmd = (...values) => bytes.push(...values)
  cmd(TELNET.IAC, TELNET.WILL, TELNET.TTYPE)
  cmd(TELNET.IAC, TELNET.WILL, TELNET.NAWS)
  cmd(TELNET.IAC, TELNET.WILL, 3) // suppress go-ahead
  cmd(TELNET.IAC, TELNET.DO, 3)
  socket.write(Buffer.from(bytes))
  telnetNaws(socket, width, height)
}

function telnetNaws(socket, width, height) {
  const w = Math.max(1, Math.min(65535, width || 120))
  const h = Math.max(1, Math.min(65535, height || 32))
  try {
    socket.write(
      Buffer.from([
        TELNET.IAC, TELNET.SB, TELNET.NAWS,
        (w >> 8) & 0xff, w & 0xff, (h >> 8) & 0xff, h & 0xff,
        TELNET.IAC, TELNET.SE,
      ]),
    )
  } catch {
    /* the socket may already be closed */
  }
}

/* Strip Telnet commands and answer the few options we advertise. A Telnet
   server sends IAC negotiation before and during the login prompt; those bytes
   are not text and used to appear as `ÿý` in the log. The parser keeps a
   partial command for the next chunk. */
function filterTelnet(socket, state, chunk) {
  const data = state.pending.length ? Buffer.concat([state.pending, chunk]) : chunk
  const out = []
  let i = 0
  while (i < data.length) {
    const byte = data[i]
    if (byte !== TELNET.IAC) {
      out.push(byte)
      i += 1
      continue
    }
    if (i + 1 >= data.length) break
    const command = data[i + 1]
    if (command === TELNET.IAC) {
      out.push(TELNET.IAC)
      i += 2
      continue
    }
    if (command === TELNET.SB) {
      let end = -1
      for (let j = i + 2; j + 1 < data.length; j += 1) {
        if (data[j] === TELNET.IAC && data[j + 1] === TELNET.SE) {
          end = j
          break
        }
      }
      if (end < 0) break
      const option = data[i + 2]
      const payload = data.subarray(i + 3, end)
      if (option === TELNET.TTYPE && payload[0] === 1) {
        socket.write(
          Buffer.from([TELNET.IAC, TELNET.SB, TELNET.TTYPE, 0, ...Buffer.from('xterm-256color'), TELNET.IAC, TELNET.SE]),
        )
      }
      i = end + 2
      continue
    }
    if (
      command === TELNET.WILL ||
      command === TELNET.WONT ||
      command === TELNET.DO ||
      command === TELNET.DONT
    ) {
      if (i + 2 >= data.length) break
      const option = data[i + 2]
      if (command === TELNET.DO) {
        if (option === TELNET.TTYPE) {
          socket.write(
            Buffer.from([TELNET.IAC, TELNET.SB, TELNET.TTYPE, 0, ...Buffer.from('xterm-256color'), TELNET.IAC, TELNET.SE]),
          )
        } else if (option === TELNET.NAWS) {
          telnetNaws(socket, state.width, state.height)
        } else if (option === 3) {
          socket.write(Buffer.from([TELNET.IAC, TELNET.WILL, option]))
        } else {
          socket.write(Buffer.from([TELNET.IAC, TELNET.WONT, option]))
        }
      } else if (command === TELNET.WILL) {
        socket.write(Buffer.from([TELNET.IAC, TELNET.DO, option]))
      }
      i += 3
      continue
    }
    // Other two-byte Telnet commands (NOP, GA, AYT …) carry no text.
    i += 2
  }
  state.pending = Buffer.from(data.subarray(i))
  return Buffer.from(out)
}

function openTelnet(id, host, port, cols, rows) {
  const existing = telnetChannels.get(id)
  if (existing && !existing.closed) return Promise.resolve({ ok: true, reused: true })
  const width = Math.max(20, Math.min(400, Number(cols) || 120))
  const height = Math.max(6, Math.min(200, Number(rows) || 32))
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const socket = net.connect({ host, port: Number(port) || 23 })
    const parser = { pending: Buffer.alloc(0), width, height }
    const channel = {
      id,
      socket,
      lines: [],
      base: 0,
      seq: 0,
      rev: 0,
      partial: Buffer.alloc(0),
      closed: false,
      error: null,
      waiters: [],
      banner: '',
      started,
      droppedBytes: 0,
      alternateDropped: false,
      lastDropWarn: 0,
      pendingNotices: [],
      stream: {
        write: (data) => {
          if (channel.closed) return
          // Telnet needs CRLF on the wire; the terminal sends a bare CR.
          socket.write(data.replace(/\r(?!\n)/g, '\r\n'))
        },
        close: () => socket.destroy(),
        setWindow: (nextRows, nextCols) => {
          parser.width = nextCols
          parser.height = nextRows
          telnetNaws(socket, nextCols, nextRows)
        },
      },
    }
    const timer = setTimeout(() => {
      if (channel.closed) return
      channel.closed = true
      socket.destroy()
      reject(new Error(`Telnet 连接超时：${host}:${port} 没有在 15 秒内响应`))
    }, 15_000)
    socket.once('connect', () => {
      clearTimeout(timer)
      channel.banner = `${host}:${port}`
      telnetChannels.set(id, channel)
      telnetNegotiate(socket, width, height)
      resolve({ ok: true, reused: false, banner: channel.banner, latency_ms: Date.now() - started })
    })
    socket.on('data', (chunk) => {
      const text = filterTelnet(socket, parser, chunk)
      if (text.length) feedShell(channel, text)
    })
    socket.on('error', (error) => {
      channel.error = error.message
      channel.closed = true
      if (!telnetChannels.has(id)) reject(new Error(`Telnet 连接失败：${error.message}`))
      notifyShell(channel)
    })
    socket.on('close', () => {
      clearTimeout(timer)
      channel.closed = true
      notifyShell(channel)
    })
  })
}

function closeTelnet(id) {
  const channel = telnetChannels.get(id)
  if (!channel) return
  telnetChannels.delete(id)
  channel.closed = true
  try {
    channel.socket.destroy()
  } catch {
    /* already gone */
  }
  notifyShell(channel)
}


async function removeRemote(sftp, target) {
  const info = await new Promise((resolve, reject) => {
    sftp.lstat(target, (error, stats) => (error ? reject(error) : resolve(stats)))
  })
  if (info.isDirectory()) {
    const list = await new Promise((resolve, reject) => {
      sftp.readdir(target, (error, entries) => (error ? reject(error) : resolve(entries)))
    })
    for (const entry of list) {
      if (entry.filename === '.' || entry.filename === '..') continue
      await removeRemote(sftp, joinRemote(target.replace(/\/+$/, ''), entry.filename))
    }
    await new Promise((resolve, reject) => {
      sftp.rmdir(target, (error) => (error ? reject(error) : resolve()))
    })
  } else {
    await new Promise((resolve, reject) => {
      sftp.unlink(target, (error) => (error ? reject(error) : resolve()))
    })
  }
}

/* ------------------------------------------------------------------ */
/* local files                                                         */
/* ------------------------------------------------------------------ */

async function listLocal(inputPath) {
  const target = path.resolve(expandHome(inputPath || '~'))
  const entries = await fsp.readdir(target, { withFileTypes: true })
  const rows = []
  for (const entry of entries) {
    const full = path.join(target, entry.name)
    let stats
    try {
      stats = await fsp.lstat(full)
    } catch {
      continue
    }
    const kind = entry.isSymbolicLink() ? 'link' : entry.isDirectory() ? 'dir' : 'file'
    rows.push({
      name: entry.name,
      path: full,
      kind,
      size: kind === 'file' ? stats.size : 0,
      modified_ms: stats.mtimeMs,
      permission: permissionString(stats.mode & 0o777, kind),
      owner: String(stats.uid ?? ''),
    })
  }
  rows.sort((a, b) => {
    if (a.kind === 'dir' && b.kind !== 'dir') return -1
    if (a.kind !== 'dir' && b.kind === 'dir') return 1
    return a.name.localeCompare(b.name, 'zh')
  })
  return { path: target, entries: rows }
}

function localExec(command) {
  return new Promise((resolve) => {
    const started = Date.now()
    execChild(
      command,
      {
        timeout: EXEC_TIMEOUT_MS,
        maxBuffer: MAX_OUTPUT,
        windowsHide: true,
        /* Keep raw bytes: a Windows bridge machine answers in GBK too. */
        encoding: 'buffer',
      },
      (error, stdout, stderr) => {
        const code =
          error && typeof error.code === 'number'
            ? error.code
            : error
              ? 1
              : 0
        const out = decodeOutputBytes(stdout)
        const err =
          decodeOutputBytes(stderr) ||
          (error && typeof error.code !== 'number' ? error.message : '')
        resolve({
          stdout: out,
          stderr: err,
          exit_code: code,
          duration_ms: Date.now() - started,
        })
      },
    )
  })
}

/* ------------------------------------------------------------------ */
/* HTTP API                                                            */
/* ------------------------------------------------------------------ */

function sessionFor(id) {
  const session = sessions.get(id)
  if (!session) throw new Error('会话已断开，请重新连接')
  if (session.dead) throw new Error('会话已断开，请重新连接')
  return session
}

/* File actions may revive a session that went idle; they must be allowed to
   see a dead record so they can rebuild it. */
function sessionRecord(id) {
  const session = sessions.get(id)
  if (!session) throw new Error('会话已断开，请重新连接')
  return session
}

function trackSession(session) {
  const id = session.id
  session.client.on('close', () => {
    session.dead = true
    closeShell(id)
    closeTelnet(id)
    /* Keep the record (and the credentials in memory) so the next file action
       can silently rebuild the SSH session; `session/state` reports it as
       disconnected meanwhile. */
  })
  session.client.on('end', () => {
    session.dead = true
    closeShell(id)
    closeTelnet(id)
  })
}

async function reconnectSession(session) {
  if (!session.input) throw new Error('会话已断开，请重新连接')
  const { client, info } = await connectSsh(session.input)
  try {
    session.client.end()
  } catch {
    /* already gone */
  }
  session.client = client
  session.info = info
  session.sftp = null
  session.sftpPending = null
  session.dead = false
  trackSession(session)
  return session
}

const CHANNEL_ERROR =
  /channel|closed|not connected|timed out|timeout|no response|socket|ECONN|EPIPE|ETIMEDOUT|Unable to startup/i

/**
 * Run an SFTP action with one transparent recovery. A server may close an idle
 * SFTP channel (or the NAT may drop the TCP connection) while the user is away;
 * the next click should work instead of failing with “Unable to startup
 * channel”.
 */
async function withSftp(session, action) {
  if (session.dead) await reconnectSession(session)
  try {
    return await action(await getSftp(session))
  } catch (error) {
    const message = String(error?.message || error)
    if (!CHANNEL_ERROR.test(message)) throw error
    session.sftp = null
    session.sftpPending = null
    await reconnectSession(session)
    return action(await getSftp(session))
  }
}

const MAX_AI_PROMPT = 200_000
const MAX_AI_OUTPUT = 2 * 1024 * 1024

/**
 * Run the configured headless DSH command and feed it the terminal excerpt on
 * stdin. The task never becomes part of a shell command line, so long logs and
 * quotes are safe. The child is killed when the caller's timeout expires.
 */
function runAiAnalyze(input) {
  const text = String(input?.text || '').slice(0, MAX_AI_PROMPT)
  const command = String(input?.command || 'dsh headless').trim().slice(0, 300)
  const timeoutSeconds = Math.min(900, Math.max(20, Number(input?.timeoutSeconds) || 180))
  if (!text.trim()) return Promise.reject(new Error('没有可分析的终端内容'))
  if (!command) return Promise.reject(new Error('请先在设置里填写 DSH 无头模式命令'))
  return new Promise((resolve, reject) => {
    const started = Date.now()
    let child
    try {
      child = spawn(command, {
        shell: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      })
    } catch (error) {
      reject(new Error(`无法启动 AI 分析命令：${error?.message || error}`))
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      try {
        child.kill('SIGKILL')
      } catch {
        /* already gone */
      }
    }, timeoutSeconds * 1000)
    const finish = (error, result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error) reject(error)
      else resolve(result)
    }
    child.stdout.on('data', (chunk) => {
      if (stdout.length < MAX_AI_OUTPUT) stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk) => {
      if (stderr.length < MAX_AI_OUTPUT) stderr += chunk.toString('utf8')
    })
    child.on('error', (error) => finish(new Error(`无法启动 AI 分析命令：${error.message}`)))
    child.on('close', (code) => {
      if (timedOut) {
        finish(new Error(`AI 分析超过 ${timeoutSeconds} 秒，已中止`))
        return
      }
      const answer = stdout.trim()
      if (!answer) {
        finish(new Error(stderr.trim() || `AI 分析命令退出（code ${code}），没有返回内容`))
        return
      }
      finish(null, {
        text: answer,
        stderr: stderr.trim().slice(0, 4000),
        exit_code: typeof code === 'number' ? code : -1,
        duration_ms: Date.now() - started,
      })
    })
    try {
      child.stdin.end(text, 'utf8')
    } catch (error) {
      finish(new Error(`无法把终端内容交给 AI：${error?.message || error}`))
    }
  })
}

async function handleApi(req, res, url) {
  const route = url.pathname.replace(/^\/api\//, '')

  if (route === 'health') {
    json(res, 200, {
      ok: true,
      app: 'debuginssh-bridge',
      version: APP_VERSION,
      ssh: true,
      sftp: true,
      shell: true,
      localShell: true,
      telnet: true,
      pty: Boolean(localPtyPython()),
      ai: true,
      platform: `${process.platform}-${process.arch}`,
      node: process.version,
    })
    return
  }

  if (req.method !== 'POST') {
    json(res, 405, { error: '这个接口只接受 POST' })
    return
  }

  const body = await readBody(req)

  switch (route) {
    case 'ai/analyze': {
      try {
        const result = await runAiAnalyze(body)
        json(res, 200, result)
      } catch (error) {
        json(res, 502, { error: String(error?.message || error) })
      }
      return
    }
    case 'connect': {
      const input = body.input || body
      const { client, info } = await connectSsh(input)
      const previous = sessions.get(input.id)
      if (previous) {
        closeShell(input.id)
        try {
          previous.client.end()
        } catch {
          /* already gone */
        }
        sessions.delete(input.id)
      }
      const session = {
        id: input.id,
        input,
        client,
        info,
        sftp: null,
        sftpPending: null,
        dead: false,
      }
      trackSession(session)
      sessions.set(input.id, session)
      json(res, 200, info)
      return
    }
    case 'session/state': {
      const id = String(body.id ?? '')
      const session = sessions.get(id)
      const connected = Boolean(
        session &&
          !session.dead &&
          session.client &&
          session.client._sock &&
          !session.client._sock.destroyed,
      )
      json(res, 200, { connected, shell: shells.has(id) || localShells.has(id) })
      return
    }
    case 'test': {
      const input = body.input || body
      const { client, info } = await connectSsh(input)
      client.end()
      json(res, 200, info)
      return
    }
    case 'exec': {
      const session = sessionFor(body.id)
      const checked = validateRemoteCommand(body.command)
      if (!checked.ok) {
        json(res, 400, { error: checked.error })
        return
      }
      json(res, 200, await runRemoteCommand(session.client, checked.value))
      return
    }
    case 'shell/open': {
      json(res, 200, await openShell(String(body.id ?? ''), body.cols, body.rows))
      return
    }
    case 'shell/read': {
      const shell = shells.get(String(body.id ?? ''))
      if (!shell) throw new Error('交互终端没有启动，请重新连接')
      const seq = Math.max(0, Number(body.seq) || 0)
      const rev = Math.max(0, Number(body.rev) || 0)
      const wait = Math.min(SHELL_POLL_MS, Math.max(0, Number(body.timeout) || SHELL_POLL_MS))
      await waitForShell(shell, seq, rev, wait)
      json(res, 200, shellSnapshot(shell, seq))
      return
    }
    case 'shell/write': {
      const shell = shells.get(String(body.id ?? ''))
      if (!shell) throw new Error('交互终端已经结束，请重新连接')
      const data = String(body.data ?? '')
      if (data && !shell.closed) shell.stream.write(data)
      json(res, 200, { ok: true })
      return
    }
    case 'shell/resize': {
      const shell = shells.get(String(body.id ?? ''))
      if (shell && !shell.closed) {
        const cols = Math.max(20, Math.min(400, Number(body.cols) || 120))
        const rows = Math.max(6, Math.min(200, Number(body.rows) || 32))
        try {
          shell.stream.setWindow(rows, cols, 0, 0)
        } catch {
          /* resizing is best effort */
        }
      }
      json(res, 200, { ok: true })
      return
    }
    case 'shell/close': {
      closeShell(String(body.id ?? ''))
      json(res, 200, { ok: true })
      return
    }
    case 'local/shell/open': {
      json(res, 200, await openLocalShell(String(body.id ?? ''), body.cols, body.rows))
      return
    }
    case 'local/shell/read': {
      const shell = localShells.get(String(body.id ?? ''))
      if (!shell) throw new Error('本地终端没有启动，请重新连接')
      const seq = Math.max(0, Number(body.seq) || 0)
      const rev = Math.max(0, Number(body.rev) || 0)
      const wait = Math.min(SHELL_POLL_MS, Math.max(0, Number(body.timeout) || SHELL_POLL_MS))
      await waitForShell(shell, seq, rev, wait)
      json(res, 200, shellSnapshot(shell, seq))
      return
    }
    case 'local/shell/write': {
      const shell = localShells.get(String(body.id ?? ''))
      if (!shell) throw new Error('本地终端已经结束，请重新连接')
      const data = String(body.data ?? '')
      if (data && !shell.closed) {
        /* The shell reads lines from a pipe, not a PTY, so a bare CR from the
           input box must become the newline it is waiting for. */
        shell.stream.write(data.replace(/\r(?!\n)/g, '\n'))
      }
      json(res, 200, { ok: true })
      return
    }
    case 'local/shell/resize': {
      json(res, 200, { ok: true })
      return
    }
    case 'local/shell/close': {
      closeLocalShell(String(body.id ?? ''))
      json(res, 200, { ok: true })
      return
    }
    case 'telnet/open': {
      const id = String(body.id ?? '')
      json(
        res,
        200,
        await openTelnet(
          id,
          String(body.host ?? ''),
          Number(body.port) || 23,
          body.cols,
          body.rows,
        ),
      )
      return
    }
    case 'telnet/read': {
      const channel = telnetChannels.get(String(body.id ?? ''))
      if (!channel) throw new Error('Telnet 会话没有启动，请重新连接')
      const seq = Math.max(0, Number(body.seq) || 0)
      const rev = Math.max(0, Number(body.rev) || 0)
      const wait = Math.min(SHELL_POLL_MS, Math.max(0, Number(body.timeout) || SHELL_POLL_MS))
      await waitForShell(channel, seq, rev, wait)
      json(res, 200, shellSnapshot(channel, seq))
      return
    }
    case 'telnet/write': {
      const channel = telnetChannels.get(String(body.id ?? ''))
      if (!channel) throw new Error('Telnet 会话已经结束，请重新连接')
      const data = String(body.data ?? '')
      if (data && !channel.closed) channel.stream.write(data)
      json(res, 200, { ok: true })
      return
    }
    case 'telnet/resize': {
      const channel = telnetChannels.get(String(body.id ?? ''))
      if (channel && !channel.closed) {
        const cols = Math.max(20, Math.min(400, Number(body.cols) || 120))
        const rows = Math.max(6, Math.min(200, Number(body.rows) || 32))
        channel.stream.setWindow(rows, cols)
      }
      json(res, 200, { ok: true })
      return
    }
    case 'telnet/close': {
      closeTelnet(String(body.id ?? ''))
      json(res, 200, { ok: true })
      return
    }
    case 'telnet/state': {
      const channel = telnetChannels.get(String(body.id ?? ''))
      json(res, 200, { connected: Boolean(channel && !channel.closed), shell: Boolean(channel) })
      return
    }
    case 'disconnect': {
      closeShell(String(body.id ?? ''))
      closeLocalShell(String(body.id ?? ''))
      closeTelnet(String(body.id ?? ''))
      const session = sessions.get(body.id)
      if (session) {
        try {
          session.client.end()
        } catch {
          /* already gone */
        }
        sessions.delete(body.id)
      }
      json(res, 200, { ok: true })
      return
    }
    case 'list': {
      const session = sessionRecord(body.id)
      const target = normalizeRemotePath(String(body.path ?? '~'), session.info.home)
      const entries = await withSftp(
        session,
        (sftp) =>
          new Promise((resolve, reject) => {
            sftp.readdir(target, (error, rows) =>
              error ? reject(new Error(error.message)) : resolve(rows),
            )
          }),
      )
      const mapped = entries
        .filter((entry) => entry.filename !== '.' && entry.filename !== '..')
        .map((entry) => {
          const attrs = entry.attrs || {}
          const kind = attrs.isDirectory?.() ? 'dir' : attrs.isSymbolicLink?.() ? 'link' : 'file'
          return {
            name: entry.filename,
            path: joinRemote(target.replace(/\/+$/, '') || '/', entry.filename),
            kind,
            size: kind === 'file' ? Number(attrs.size || 0) : 0,
            modified_ms: Number(attrs.mtime || 0) * 1000,
            permission: permissionString(Number(attrs.mode || 0) & 0o777, kind),
            owner: String(attrs.uid ?? ''),
          }
        })
      mapped.sort((a, b) => {
        if (a.kind === 'dir' && b.kind !== 'dir') return -1
        if (a.kind !== 'dir' && b.kind === 'dir') return 1
        return a.name.localeCompare(b.name, 'zh')
      })
      json(res, 200, { path: target, entries: mapped })
      return
    }
    case 'local/list': {
      json(res, 200, await listLocal(String(body.path ?? '~')))
      return
    }
    case 'local/home': {
      json(res, 200, os.homedir())
      return
    }
    case 'local/exec': {
      json(res, 200, await localExec(String(body.command ?? '')))
      return
    }
    case 'local/mkdir': {
      await fsp.mkdir(path.resolve(expandHome(String(body.path ?? ''))), { recursive: true })
      json(res, 200, { ok: true })
      return
    }
    case 'local/delete': {
      await fsp.rm(path.resolve(expandHome(String(body.path ?? ''))), { recursive: true })
      json(res, 200, { ok: true })
      return
    }
    case 'mkdir': {
      const session = sessionRecord(body.id)
      const target = normalizeRemotePath(String(body.path ?? ''), session.info.home)
      await withSftp(
        session,
        (sftp) =>
          new Promise((resolve, reject) => {
            sftp.mkdir(target, (error) => (error ? reject(new Error(error.message)) : resolve()))
          }),
      )
      json(res, 200, { ok: true })
      return
    }
    case 'delete': {
      const session = sessionRecord(body.id)
      const target = normalizeRemotePath(String(body.path ?? ''), session.info.home)
      await withSftp(session, (sftp) => removeRemote(sftp, target))
      json(res, 200, { ok: true })
      return
    }
    case 'upload': {
      const session = sessionRecord(body.id)
      const localPath = path.resolve(expandHome(String(body.localPath ?? '')))
      const remotePath = normalizeRemotePath(String(body.remotePath ?? ''), session.info.home)
      const bytes = await withSftp(
        session,
        (sftp) =>
          new Promise((resolve, reject) => {
            sftp.fastPut(localPath, remotePath, (error) => {
              if (error) reject(new Error(error.message))
              else fsp.stat(localPath).then((s) => resolve(s.size)).catch(() => resolve(0))
            })
          }),
      )
      json(res, 200, bytes)
      return
    }
    case 'download': {
      const session = sessionRecord(body.id)
      const remotePath = normalizeRemotePath(String(body.remotePath ?? ''), session.info.home)
      const localPath = path.resolve(expandHome(String(body.localPath ?? '')))
      await fsp.mkdir(path.dirname(localPath), { recursive: true })
      const bytes = await withSftp(
        session,
        (sftp) =>
          new Promise((resolve, reject) => {
            sftp.fastGet(remotePath, localPath, (error) => {
              if (error) reject(new Error(error.message))
              else fsp.stat(localPath).then((s) => resolve(s.size)).catch(() => resolve(0))
            })
          }),
      )
      json(res, 200, bytes)
      return
    }
    default:
      json(res, 404, { error: '本地服务版本较旧，不支持这个操作。请更新并重启本地服务后重试。' })
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
}

function serveStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname)
  if (pathname === '/' || !path.extname(pathname)) pathname = '/index.html'
  const target = path.resolve(DIST, `.${pathname}`)
  if (!target.startsWith(DIST + path.sep) && target !== path.join(DIST, 'index.html')) {
    res.writeHead(403).end('forbidden')
    return
  }
  fs.stat(target, (error, stats) => {
    if (error || !stats.isFile()) {
      // Single-page app fallback.
      const index = path.join(DIST, 'index.html')
      fs.readFile(index, (readError, data) => {
        if (readError) {
          res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
          res.end('还没有构建网页。请先运行 npm run build。')
          return
        }
        res.writeHead(200, {
          'content-type': MIME['.html'],
          'cache-control': 'no-cache',
        })
        res.end(data)
      })
      return
    }
    const ext = path.extname(target).toLowerCase()
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'content-length': stats.size,
      'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    fs.createReadStream(target).pipe(res)
  })
}

function openBrowser(target) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', target], { detached: true, stdio: 'ignore' }).unref()
    } else if (process.platform === 'darwin') {
      spawn('open', [target], { detached: true, stdio: 'ignore' }).unref()
    } else {
      spawn('xdg-open', [target], { detached: true, stdio: 'ignore' }).unref()
    }
  } catch {
    /* The printed URL is enough. */
  }
}

/* ------------------------------------------------------------------ */
/* start                                                               */
/* ------------------------------------------------------------------ */

const argv = process.argv.slice(2)
let port = Number(process.env.PORT || 17822)
let shouldOpen = !argv.includes('--no-open')
for (const arg of argv) {
  if (arg.startsWith('--port=')) port = Number(arg.slice(7))
  if (arg === '--open') shouldOpen = true
}
if (!Number.isFinite(port) || port < 1 || port > 65535) port = 17822

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin
  const allowed = originAllowed(origin)
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin || '*')
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'content-type')
    res.setHeader('Access-Control-Allow-Private-Network', 'true')
  }
  res.setHeader('X-Content-Type-Options', 'nosniff')

  if (req.method === 'OPTIONS') {
    if (!allowed) {
      res.writeHead(403)
      res.end()
      return
    }
    res.writeHead(204)
    res.end()
    return
  }

  let url
  try {
    url = new URL(req.url || '/', `http://127.0.0.1:${port}`)
  } catch {
    res.writeHead(400).end('bad request')
    return
  }

  try {
    if (url.pathname.startsWith('/api/')) {
      if (!allowed) {
        json(res, 403, { error: '这个网页来源没有被本地服务允许' })
        return
      }
      if (!hostAllowed(req.headers.host)) {
        json(res, 403, { error: '只接受本机地址的请求' })
        return
      }
      await handleApi(req, res, url)
      return
    }
    serveStatic(req, res, url)
  } catch (error) {
    try {
      fail(res, error)
    } catch {
      res.destroy()
    }
  }
})

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`\n端口 ${port} 已被占用。换一个端口：node bridge/server.mjs --port=17823\n`)
  } else {
    console.error(error)
  }
  process.exit(1)
})

server.listen(port, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${port}/`
  console.log(`
  DebugInSSH 本地连接服务已启动
  ─────────────────────────────
  网页地址   ${url}
  只监听本机 127.0.0.1，凭据只在内存中使用
  按 Ctrl+C 停止

  浏览器打不开时，手动复制上面的地址。
`)
  if (shouldOpen) openBrowser(url)
})

function shutdown() {
  for (const session of sessions.values()) {
    try {
      session.client.end()
    } catch {
      /* ignore */
    }
  }
  sessions.clear()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 1_000).unref()
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
