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
import { spawn, exec as execChild } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import ssh2 from 'ssh2'

const { Client } = ssh2
const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.resolve(HERE, '..', 'dist')
const APP_VERSION = '1.0.0'
const MAX_BODY = 1024 * 1024
const MAX_OUTPUT = 8 * 1024 * 1024
const EXEC_TIMEOUT_MS = 120_000

const sessions = new Map()
const shells = new Map()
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
  let text = decodeOutputBytes(shell.partial)
  const cut = Math.max(text.lastIndexOf('\r'), text.lastIndexOf('\n'))
  if (cut >= 0) text = text.slice(cut + 1)
  text = text.replace(/\u0000/g, '')
  let out = ''
  for (const character of text) {
    if (character === '\b') out = out.slice(0, -1)
    else out += character
  }
  return out.slice(-4000)
}

function notifyShell(shell) {
  const waiters = shell.waiters.splice(0)
  for (const wake of waiters) wake()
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
  if (shell.lines.length > MAX_SHELL_LINES) {
    const drop = shell.lines.length - MAX_SHELL_LINES
    shell.lines.splice(0, drop)
    shell.base += drop
  }
  notifyShell(shell)
}

function shellSnapshot(shell, seq) {
  if (seq < shell.base) {
    return {
      seq: shell.seq,
      rev: shell.rev,
      lines: shell.lines.map((line) => decodeOutputBytes(line)),
      tail: shellTail(shell),
      closed: shell.closed,
      reset: true,
    }
  }
  const start = seq - shell.base
  return {
    seq: shell.seq,
    rev: shell.rev,
    lines: shell.lines.slice(start).map((line) => decodeOutputBytes(line)),
    tail: shellTail(shell),
    closed: shell.closed,
    reset: false,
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
      if (error) reject(new Error(`无法打开 SFTP：${error.message}`))
      else {
        session.sftp = sftp
        resolve(sftp)
      }
    })
  })
  return session.sftpPending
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
  return session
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
    case 'connect': {
      const input = body.input || body
      const { client, info } = await connectSsh(input)
      const previous = sessions.get(input.id)
      if (previous) {
        closeShell(input.id)
        previous.client.end()
        sessions.delete(input.id)
      }
      client.on('close', () => {
        closeShell(input.id)
        const current = sessions.get(input.id)
        if (current?.client === client) sessions.delete(input.id)
      })
      sessions.set(input.id, { client, info, sftp: null, sftpPending: null })
      json(res, 200, info)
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
      json(res, 200, await runRemoteCommand(session.client, String(body.command ?? '')))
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
    case 'disconnect': {
      closeShell(String(body.id ?? ''))
      const session = sessions.get(body.id)
      if (session) {
        session.client.end()
        sessions.delete(body.id)
      }
      json(res, 200, { ok: true })
      return
    }
    case 'list': {
      const session = sessionFor(body.id)
      const sftp = await getSftp(session)
      const target = normalizeRemotePath(String(body.path ?? '~'), session.info.home)
      const entries = await new Promise((resolve, reject) => {
        sftp.readdir(target, (error, rows) => (error ? reject(new Error(error.message)) : resolve(rows)))
      })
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
      const session = sessionFor(body.id)
      const sftp = await getSftp(session)
      const target = normalizeRemotePath(String(body.path ?? ''), session.info.home)
      await new Promise((resolve, reject) => {
        sftp.mkdir(target, (error) => (error ? reject(new Error(error.message)) : resolve()))
      })
      json(res, 200, { ok: true })
      return
    }
    case 'delete': {
      const session = sessionFor(body.id)
      const sftp = await getSftp(session)
      const target = normalizeRemotePath(String(body.path ?? ''), session.info.home)
      await removeRemote(sftp, target)
      json(res, 200, { ok: true })
      return
    }
    case 'upload': {
      const session = sessionFor(body.id)
      const sftp = await getSftp(session)
      const localPath = path.resolve(expandHome(String(body.localPath ?? '')))
      const remotePath = normalizeRemotePath(String(body.remotePath ?? ''), session.info.home)
      const bytes = await new Promise((resolve, reject) => {
        sftp.fastPut(localPath, remotePath, (error) => {
          if (error) reject(new Error(error.message))
          else fsp.stat(localPath).then((s) => resolve(s.size)).catch(() => resolve(0))
        })
      })
      json(res, 200, bytes)
      return
    }
    case 'download': {
      const session = sessionFor(body.id)
      const sftp = await getSftp(session)
      const remotePath = normalizeRemotePath(String(body.remotePath ?? ''), session.info.home)
      const localPath = path.resolve(expandHome(String(body.localPath ?? '')))
      await fsp.mkdir(path.dirname(localPath), { recursive: true })
      const bytes = await new Promise((resolve, reject) => {
        sftp.fastGet(remotePath, localPath, (error) => {
          if (error) reject(new Error(error.message))
          else fsp.stat(localPath).then((s) => resolve(s.size)).catch(() => resolve(0))
        })
      })
      json(res, 200, bytes)
      return
    }
    default:
      json(res, 404, { error: '未知的接口' })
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
