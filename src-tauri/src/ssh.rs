use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use ssh2::{ExtendedData, Session, Sftp};
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Sender, TryRecvError};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant, UNIX_EPOCH};
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};

/* Issue #39: a release build has no console, so every child process must be
   created without one or Windows flashes an empty console window. */
#[cfg(windows)]
trait HideConsole {
    fn hide_console(&mut self) -> &mut Self;
}

#[cfg(windows)]
impl HideConsole for std::process::Command {
    fn hide_console(&mut self) -> &mut Self {
        use std::os::windows::process::CommandExt;
        self.creation_flags(0x0800_0000)
    }
}

#[cfg(not(windows))]
trait HideConsole {
    fn hide_console(&mut self) -> &mut Self;
}

#[cfg(not(windows))]
impl HideConsole for std::process::Command {
    fn hide_console(&mut self) -> &mut Self {
        self
    }
}

const SHELL_LINES: usize = 5000;
const SHELL_PARTIAL: usize = 262_144;

/* Native terminal flow control (app/MECHANICS.md §25), from
   OutputQueue::enqueue 0x28374d0 and TerminalOutputSubscription::should_warn
   0x212fa50: one batch grows while it stays below 0x4001 bytes, a tab may hold
   eight batches and the saturated-queue warning is throttled to 30 s. */
const SHELL_OUTPUT_BATCH_BYTES: usize = 16 * 1024;
const SHELL_OUTPUT_MAX_BATCHES_PER_TAB: usize = 8;
const SHELL_MAX_OUTPUT_BYTES: usize =
    SHELL_OUTPUT_BATCH_BYTES * SHELL_OUTPUT_MAX_BATCHES_PER_TAB;
const SHELL_DROP_WARN_INTERVAL: Duration = Duration::from_secs(30);
const SHELL_DROP_NOTICE: &str =
    "[FileTerm: local terminal output dropped ";
const SHELL_RESYNC_NOTICE: &str =
    "[FileTerm: dropped output may include alternate screen transitions; terminal state may be inconsistent \u{2014} run `reset` or Ctrl+L to resync]";

pub enum ShellCommand {
    Write(Vec<u8>),
    Resize(u32, u32),
    Close,
}

#[derive(Default)]
pub struct ShellBuffer {
    pub lines: Vec<Vec<u8>>,
    pub base: u64,
    pub seq: u64,
    pub rev: u64,
    pub partial: Vec<u8>,
    pub closed: bool,
    pub error: Option<String>,
    pub exit: Option<i32>,
    pub dropped_bytes: usize,
    pub alternate_dropped: bool,
    pub last_drop_warn: Option<Instant>,
    pub pending_notices: Vec<String>,
}

pub struct ShellHandle {
    pub input: Mutex<Sender<ShellCommand>>,
    pub buffer: Arc<(Mutex<ShellBuffer>, Condvar)>,
}

pub struct LocalShellHandle {
    pub master: Mutex<Box<dyn MasterPty + Send>>,
    pub writer: Mutex<Box<dyn Write + Send>>,
    pub child: Mutex<Box<dyn Child + Send + Sync>>,
    pub buffer: Arc<(Mutex<ShellBuffer>, Condvar)>,
}

pub struct TelnetHandle {
    pub writer: Mutex<TcpStream>,
    pub buffer: Arc<(Mutex<ShellBuffer>, Condvar)>,
    pub cols: Arc<Mutex<u32>>,
    pub rows: Arc<Mutex<u32>>,
}

#[derive(Default)]
pub struct AppState {
    pub sessions: Mutex<HashMap<String, Session>>,
    pub inputs: Mutex<HashMap<String, ConnectInput>>,
    pub shells: Mutex<HashMap<String, ShellHandle>>,
    pub local_shells: Mutex<HashMap<String, LocalShellHandle>>,
    pub telnet: Mutex<HashMap<String, TelnetHandle>>,
}

#[derive(Serialize)]
pub struct ShellRead {
    pub seq: u64,
    pub rev: u64,
    pub lines: Vec<String>,
    pub tail: String,
    pub closed: bool,
    pub reset: bool,
}

#[derive(Serialize)]
pub struct ShellOpen {
    pub ok: bool,
    pub reused: bool,
}

#[derive(Deserialize, Clone)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum AuthInput {
    Password {
        password: String,
    },
    Key {
        #[serde(rename = "keyPath")]
        key_path: String,
        passphrase: Option<String>,
    },
    Agent,
}

#[derive(Deserialize, Clone)]
pub struct ConnectInput {
    pub id: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth: AuthInput,
}

#[derive(Serialize)]
pub struct ConnectInfo {
    pub fingerprint: String,
    pub banner: String,
    pub latency_ms: u64,
    pub home: String,
}

#[derive(Serialize)]
pub struct ExecResult {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
    pub duration_ms: u64,
}

#[derive(Serialize)]
pub struct AiAnalyzeResult {
    pub text: String,
    pub stderr: String,
    pub exit_code: i32,
    pub duration_ms: u64,
}

#[derive(Serialize)]
pub struct DirListing {
    pub path: String,
    pub entries: Vec<FileItem>,
}

#[derive(Serialize, Clone)]
pub struct FileItem {
    pub name: String,
    pub path: String,
    pub kind: String,
    pub size: u64,
    pub modified_ms: u64,
    pub permission: String,
    pub owner: String,
}

fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("USERPROFILE").map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."))
}

fn expand_local(input: &str) -> PathBuf {
    let trimmed = input.trim();
    if trimmed == "~" {
        return home_dir();
    }
    if let Some(rest) = trimmed.strip_prefix("~/") {
        return home_dir().join(rest);
    }
    PathBuf::from(trimmed)
}

fn describe(err: impl std::fmt::Display, what: &str) -> String {
    format!("{what}：{err}")
}

fn auth(session: &Session, username: &str, input: &AuthInput) -> Result<(), String> {
    match input {
        AuthInput::Password { password } => session
            .userauth_password(username, password)
            .map_err(|e| describe(e, "密码认证失败")),
        AuthInput::Key {
            key_path,
            passphrase,
        } => {
            let path = expand_local(key_path);
            if !path.is_file() {
                return Err(format!("找不到密钥文件：{}", path.display()));
            }
            session
                .userauth_pubkey_file(username, None, &path, passphrase.as_deref())
                .map_err(|e| describe(e, "密钥认证失败"))
        }
        AuthInput::Agent => session
            .userauth_agent(username)
            .map_err(|e| describe(e, "SSH Agent 认证失败")),
    }
}

pub fn connect(input: &ConnectInput) -> Result<(Session, ConnectInfo), String> {
    let start = Instant::now();
    let address = format!("{}:{}", input.host.trim(), input.port);
    let addrs: Vec<_> = address
        .to_socket_addrs()
        .map_err(|e| describe(e, "无法解析主机地址"))?
        .collect();
    if addrs.is_empty() {
        return Err(format!("无法解析主机地址：{address}"));
    }
    let mut last_err = String::new();
    let mut stream = None;
    for addr in addrs {
        match TcpStream::connect_timeout(&addr, Duration::from_secs(10)) {
            Ok(s) => {
                stream = Some(s);
                break;
            }
            Err(e) => last_err = e.to_string(),
        }
    }
    let stream = stream.ok_or_else(|| format!("连接 {} 失败：{last_err}", address))?;
    stream
        .set_read_timeout(Some(Duration::from_secs(120)))
        .map_err(|e| e.to_string())?;
    stream
        .set_write_timeout(Some(Duration::from_secs(120)))
        .map_err(|e| e.to_string())?;

    let mut session = Session::new().map_err(|e| describe(e, "无法初始化 SSH 会话"))?;
    session.set_tcp_stream(stream);
    session.handshake().map_err(|e| describe(e, "SSH 握手失败"))?;
    session.set_timeout(120_000);
    auth(&session, &input.username, &input.auth)?;
    if !session.authenticated() {
        return Err("认证未完成，请检查用户名和凭据".into());
    }
    let _ = session.set_keepalive(true, 30);

    let fingerprint = session
        .host_key()
        .map(|(key, _)| {
            let mut hasher = Sha256::new();
            hasher.update(key);
            format!("SHA256:{}", hex(&hasher.finalize()))
        })
        .unwrap_or_else(|| "未知".into());
    let banner = session.banner().unwrap_or("").trim().to_string();
    let home = session
        .sftp()
        .ok()
        .and_then(|sftp| sftp.realpath(Path::new(".")).ok())
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|| "/".into());

    let info = ConnectInfo {
        fingerprint,
        banner,
        latency_ms: start.elapsed().as_millis() as u64,
        home,
    };
    Ok((session, info))
}

fn hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

/// Remote output is bytes: Linux hosts speak UTF-8, Chinese Windows hosts
/// (cmd.exe, ipconfig, PowerShell host programs) speak GBK/CP936. Decode
/// strictly as UTF-8 first and fall back to GB18030 (a GBK superset) so
/// Chinese labels are readable instead of U+FFFD mojibake.
fn decode_output(bytes: &[u8]) -> String {
    match std::str::from_utf8(bytes) {
        Ok(text) => text.to_owned(),
        Err(_) => {
            // A Windows host can mix encodings in one session: cmd.exe's own
            // messages are UTF-8 while legacy tools print in GBK. Decode line
            // by line so the readable half stays readable.
            let mut out = String::new();
            for (index, line) in bytes.split(|byte| *byte == b'\n').enumerate() {
                if index > 0 {
                    out.push('\n');
                }
                match std::str::from_utf8(line) {
                    Ok(text) => out.push_str(text),
                    Err(_) => {
                        let (decoded, _, _) = encoding_rs::GB18030.decode(line);
                        out.push_str(&decoded);
                    }
                }
            }
            out
        }
    }
}

pub fn exec(state: &AppState, id: &str, command: &str) -> Result<ExecResult, String> {
    let sessions = state.sessions.lock().map_err(|_| "会话列表已损坏")?;
    let session = sessions
        .get(id)
        .ok_or_else(|| "连接未建立或已关闭，请重新连接".to_string())?;
    let start = Instant::now();
    let mut channel = session
        .channel_session()
        .map_err(|e| describe(e, "无法创建命令通道"))?;
    channel
        .handle_extended_data(ExtendedData::Normal)
        .map_err(|e| e.to_string())?;
    channel
        .exec(command)
        .map_err(|e| describe(e, "命令执行失败"))?;

    let mut stdout = Vec::new();
    let mut chunk = [0u8; 8192];
    loop {
        match channel.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                if stdout.len() < 2 * 1024 * 1024 {
                    stdout.extend_from_slice(&chunk[..n]);
                }
            }
            Err(e) => return Err(describe(e, "读取命令输出失败")),
        }
    }
    let mut stderr = Vec::new();
    channel
        .stderr()
        .read_to_end(&mut stderr)
        .map_err(|e| describe(e, "读取错误输出失败"))?;
    channel.wait_close().map_err(|e| e.to_string())?;

    Ok(ExecResult {
        stdout: decode_output(&stdout),
        stderr: decode_output(&stderr),
        exit_code: channel.exit_status().unwrap_or(-1),
        duration_ms: start.elapsed().as_millis() as u64,
    })
}

fn feed_shell(buffer: &mut ShellBuffer, chunk: &[u8]) {
    buffer.rev = buffer.rev.wrapping_add(1);
    let mut data = std::mem::take(&mut buffer.partial);
    data.extend_from_slice(chunk);
    let mut start = 0usize;
    while let Some(pos) = data[start..].iter().position(|&byte| byte == b'\n') {
        let end = start + pos;
        let mut line = data[start..end].to_vec();
        if line.last() == Some(&b'\r') {
            line.pop();
        }
        buffer.lines.push(line);
        buffer.seq += 1;
        start = end + 1;
    }
    if start > 0 {
        data.drain(..start);
    }
    if data.len() > SHELL_PARTIAL {
        let drop = data.len() - SHELL_PARTIAL;
        data.drain(..drop);
    }
    buffer.partial = data;
    cap_shell_output(buffer);
}

/// ESC [?1049h/l, ?1047h/l or ?47h/l switches the alternate screen.
fn has_alt_screen_transition(line: &[u8]) -> bool {
    let mut index = 0;
    while index + 4 < line.len() {
        if line[index] == 0x1b && line[index + 1] == b'[' && line[index + 2] == b'?' {
            let rest = &line[index + 3..];
            for digits in [b"1049".as_slice(), b"1047".as_slice(), b"47".as_slice()] {
                if rest.starts_with(digits) {
                    if let Some(&next) = rest.get(digits.len()) {
                        if next == b'h' || next == b'l' {
                            return true;
                        }
                    }
                }
            }
        }
        index += 1;
    }
    false
}

/// Mirrors the per-tab budget of `OutputQueue::enqueue` (0x28374d0): keep the
/// newest 8 × 16 KiB, count the discarded bytes, and append the original's
/// drop notice (plus the alt-screen resync hint). The notice is throttled the
/// way `should_warn` (0x212fa50) throttles the warning: once every 30 s.
fn cap_shell_output(buffer: &mut ShellBuffer) {
    let mut bytes = 0usize;
    let mut start = buffer.lines.len();
    for index in (0..buffer.lines.len()).rev() {
        let size = buffer.lines[index].len() + 1;
        if bytes + size > SHELL_MAX_OUTPUT_BYTES {
            break;
        }
        bytes += size;
        start = index;
    }
    start = start.max(buffer.lines.len().saturating_sub(SHELL_LINES));
    if start >= buffer.lines.len() && !buffer.lines.is_empty() {
        start = buffer.lines.len() - 1;
    }
    if start == 0 {
        return;
    }
    let dropped: Vec<Vec<u8>> = buffer.lines.drain(..start).collect();
    buffer.base += start as u64;
    let mut dropped_bytes = 0usize;
    let mut alternate = false;
    for line in &dropped {
        dropped_bytes += line.len() + 1;
        if !alternate && has_alt_screen_transition(line) {
            alternate = true;
        }
    }
    buffer.dropped_bytes += dropped_bytes;
    if alternate {
        buffer.alternate_dropped = true;
    }
    let now = Instant::now();
    let due = buffer
        .last_drop_warn
        .map_or(true, |last| now.duration_since(last) >= SHELL_DROP_WARN_INTERVAL);
    let notice = format!(
        "{}{} bytes while the renderer was busy]",
        SHELL_DROP_NOTICE, buffer.dropped_bytes
    );
    if !due && !alternate {
        if let Some(first) = buffer.pending_notices.first_mut() {
            *first = notice;
        }
        return;
    }
    buffer.pending_notices = vec![notice];
    if alternate || buffer.alternate_dropped {
        buffer.pending_notices.push(SHELL_RESYNC_NOTICE.to_string());
    }
    if due {
        eprintln!(
            "terminal output queue saturated dropped={} bytes",
            buffer.dropped_bytes
        );
    }
    buffer.dropped_bytes = 0;
    buffer.alternate_dropped = false;
    buffer.last_drop_warn = Some(now);
}

fn shell_tail(buffer: &ShellBuffer) -> String {
    if buffer.partial.is_empty() {
        return String::new();
    }
    let text = decode_output(&buffer.partial);
    let cut = text
        .rfind('\r')
        .into_iter()
        .chain(text.rfind('\n'))
        .max()
        .map(|index| index + text[index..].chars().next().map(|c| c.len_utf8()).unwrap_or(1))
        .unwrap_or(0);
    let mut tail = String::new();
    for character in text[cut..].chars() {
        if character == '\u{8}' {
            tail.pop();
        } else if character != '\u{0}' {
            tail.push(character);
        }
    }
    let length = tail.chars().count();
    if length > 4000 {
        return tail.chars().skip(length - 4000).collect();
    }
    tail
}

fn shell_snapshot(buffer: &mut ShellBuffer, seq: u64) -> ShellRead {
    let reset = seq < buffer.base;
    let start = if reset { 0 } else { (seq - buffer.base) as usize };
    let mut lines: Vec<String> = buffer
        .lines
        .get(start..)
        .unwrap_or(&[])
        .iter()
        .map(|line| decode_output(line))
        .collect();
    /* Notices ride with the next snapshot; storing them in `lines` would let
       a fast burst push them past the 128 KiB window before the renderer
       polls. */
    lines.extend(buffer.pending_notices.drain(..));
    ShellRead {
        seq: buffer.seq,
        rev: buffer.rev,
        lines,
        tail: shell_tail(buffer),
        closed: buffer.closed,
        reset,
    }
}

fn shell_handle(state: &AppState, id: &str) -> Result<Arc<(Mutex<ShellBuffer>, Condvar)>, String> {
    let shells = state.shells.lock().map_err(|_| "终端列表已损坏")?;
    shells
        .get(id)
        .map(|handle| Arc::clone(&handle.buffer))
        .ok_or_else(|| "交互终端没有启动，请重新连接".to_string())
}

pub fn open_shell(state: &AppState, id: &str, cols: u32, rows: u32) -> Result<ShellOpen, String> {
    {
        let shells = state.shells.lock().map_err(|_| "终端列表已损坏")?;
        if let Some(handle) = shells.get(id) {
            let (lock, _) = &*handle.buffer;
            if let Ok(buffer) = lock.lock() {
                if !buffer.closed {
                    return Ok(ShellOpen { ok: true, reused: true });
                }
            }
        }
        drop(shells);
    }
    let input = state
        .inputs
        .lock()
        .map_err(|_| "连接信息已损坏")?
        .get(id)
        .cloned()
        .ok_or_else(|| "连接信息已丢失，请重新连接".to_string())?;

    let (session, _info) = connect(&input)?;
    let mut channel = session
        .channel_session()
        .map_err(|e| describe(e, "无法创建终端通道"))?;
    let width = cols.clamp(20, 400);
    let height = rows.clamp(6, 200);
    channel
        .request_pty(
            "xterm-256color",
            None,
            Some((width, height, 0, 0)),
        )
        .map_err(|e| describe(e, "无法申请终端"))?;
    channel
        .shell()
        .map_err(|e| describe(e, "无法启动交互 Shell"))?;
    session.set_blocking(false);

    let (tx, rx) = mpsc::channel::<ShellCommand>();
    let buffer = Arc::new((Mutex::new(ShellBuffer::default()), Condvar::new()));
    let shared = Arc::clone(&buffer);
    std::thread::spawn(move || {
        let session = session;
        let mut channel = channel;
        let mut chunk = [0u8; 8192];
        let mut stop = false;
        while !stop {
            loop {
                match rx.try_recv() {
                    Ok(ShellCommand::Write(bytes)) => {
                        let mut offset = 0usize;
                        while offset < bytes.len() {
                            match channel.write(&bytes[offset..]) {
                                Ok(0) => break,
                                Ok(written) => offset += written,
                                Err(ref error)
                                    if error.kind() == std::io::ErrorKind::WouldBlock =>
                                {
                                    std::thread::sleep(Duration::from_millis(6));
                                }
                                Err(_) => break,
                            }
                        }
                        let _ = channel.flush();
                    }
                    Ok(ShellCommand::Resize(width, height)) => {
                        let _ = channel.request_pty_size(width, height, None, None);
                    }
                    Ok(ShellCommand::Close) | Err(TryRecvError::Disconnected) => {
                        stop = true;
                        break;
                    }
                    Err(TryRecvError::Empty) => break,
                }
            }
            if stop {
                break;
            }
            match channel.read(&mut chunk) {
                Ok(0) => {
                    let (lock, condvar) = &*shared;
                    if let Ok(mut buffer) = lock.lock() {
                        buffer.exit = channel.exit_status().ok();
                        buffer.closed = true;
                    }
                    condvar.notify_all();
                    break;
                }
                Ok(read) => {
                    let (lock, condvar) = &*shared;
                    if let Ok(mut buffer) = lock.lock() {
                        feed_shell(&mut buffer, &chunk[..read]);
                    }
                    condvar.notify_all();
                }
                Err(ref error) if error.kind() == std::io::ErrorKind::WouldBlock => {}
                Err(error) => {
                    let (lock, condvar) = &*shared;
                    if let Ok(mut buffer) = lock.lock() {
                        buffer.error = Some(error.to_string());
                        buffer.closed = true;
                    }
                    condvar.notify_all();
                    break;
                }
            }
            std::thread::sleep(Duration::from_millis(6));
        }
        {
            let (lock, condvar) = &*shared;
            if let Ok(mut buffer) = lock.lock() {
                buffer.closed = true;
            }
            condvar.notify_all();
        }
        let _ = channel.close();
        let _ = session.disconnect(None, "closed", None);
    });

    let mut shells = state.shells.lock().map_err(|_| "终端列表已损坏")?;
    shells.insert(
        id.to_string(),
        ShellHandle {
            input: Mutex::new(tx),
            buffer,
        },
    );
    Ok(ShellOpen { ok: true, reused: false })
}

fn wait_snapshot(
    buffer: &Arc<(Mutex<ShellBuffer>, Condvar)>,
    seq: u64,
    rev: u64,
    timeout_ms: u64,
) -> Result<ShellRead, String> {
    let (lock, condvar) = &**buffer;
    let mut guard = lock.lock().map_err(|_| "终端状态已损坏")?;
    let timeout = Duration::from_millis(timeout_ms.min(30_000));
    let deadline = Instant::now() + timeout;
    while guard.seq <= seq && guard.rev <= rev && !guard.closed {
        let now = Instant::now();
        if now >= deadline {
            break;
        }
        let (next, _) = condvar
            .wait_timeout(guard, deadline - now)
            .map_err(|_| "终端状态已损坏")?;
        guard = next;
    }
    Ok(shell_snapshot(&mut guard, seq))
}

pub fn read_shell(
    state: &AppState,
    id: &str,
    seq: u64,
    rev: u64,
    timeout_ms: u64,
) -> Result<ShellRead, String> {
    let buffer = shell_handle(state, id)?;
    wait_snapshot(&buffer, seq, rev, timeout_ms)
}

/* ------------------------------------------------------------------ */
/* Local terminal (portable-pty: ConPTY on Windows, openpty on Unix)   */
/* ------------------------------------------------------------------ */

#[cfg(windows)]
fn find_in_path(names: &[&str]) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path) {
        for name in names {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn default_local_shell() -> (String, Vec<String>) {
    if let Ok(value) = std::env::var("DEBUGINSSH_SHELL") {
        if !value.trim().is_empty() {
            return (value, Vec::new());
        }
    }
    #[cfg(windows)]
    {
        let pwsh = find_in_path(&["pwsh.exe", "pwsh"]);
        let shell = pwsh
            .or_else(|| find_in_path(&["powershell.exe", "powershell"]))
            .map(|path| path.to_string_lossy().into_owned())
            .or_else(|| std::env::var("ComSpec").ok())
            .unwrap_or_else(|| "cmd.exe".into());
        // A real ConPTY keeps the user's PowerShell profile working; -NoLogo
        // only removes the banner.
        return (shell, vec!["-NoLogo".into()]);
    }
    #[cfg(not(windows))]
    {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".into());
        (shell, Vec::new())
    }
}

pub fn open_local_shell(
    state: &AppState,
    id: &str,
    cols: u32,
    rows: u32,
) -> Result<ShellOpen, String> {
    {
        let shells = state.local_shells.lock().map_err(|_| "终端列表已损坏")?;
        if let Some(handle) = shells.get(id) {
            let (lock, _) = &*handle.buffer;
            if let Ok(buffer) = lock.lock() {
                if !buffer.closed {
                    return Ok(ShellOpen { ok: true, reused: true });
                }
            }
        }
    }
    let width = cols.clamp(20, 400);
    let height = rows.clamp(6, 200);
    let pair = native_pty_system()
        .openpty(PtySize {
            rows: height as u16,
            cols: width as u16,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("无法打开本机终端：{e}"))?;
    let (shell, args) = default_local_shell();
    let mut command = CommandBuilder::new(shell);
    for arg in args {
        command.arg(arg);
    }
    command.cwd(home_dir());
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");
    let child = pair
        .slave
        .spawn_command(command)
        .map_err(|e| format!("无法启动本机 Shell：{e}"))?;
    drop(pair.slave);
    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("无法读取本机终端：{e}"))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("无法写入本机终端：{e}"))?;
    let buffer = Arc::new((Mutex::new(ShellBuffer::default()), Condvar::new()));
    let shared = Arc::clone(&buffer);
    std::thread::spawn(move || {
        let mut chunk = [0u8; 8192];
        loop {
            match reader.read(&mut chunk) {
                Ok(0) => break,
                Ok(read) => {
                    let (lock, condvar) = &*shared;
                    if let Ok(mut buffer) = lock.lock() {
                        feed_shell(&mut buffer, &chunk[..read]);
                    }
                    condvar.notify_all();
                }
                Err(ref error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
        let (lock, condvar) = &*shared;
        if let Ok(mut buffer) = lock.lock() {
            buffer.closed = true;
        }
        condvar.notify_all();
    });

    let mut shells = state.local_shells.lock().map_err(|_| "终端列表已损坏")?;
    shells.insert(
        id.to_string(),
        LocalShellHandle {
            master: Mutex::new(pair.master),
            writer: Mutex::new(writer),
            child: Mutex::new(child),
            buffer,
        },
    );
    Ok(ShellOpen { ok: true, reused: false })
}

pub fn read_local_shell(
    state: &AppState,
    id: &str,
    seq: u64,
    rev: u64,
    timeout_ms: u64,
) -> Result<ShellRead, String> {
    let buffer = {
        let shells = state.local_shells.lock().map_err(|_| "终端列表已损坏")?;
        shells
            .get(id)
            .map(|handle| Arc::clone(&handle.buffer))
            .ok_or_else(|| "本地终端没有启动，请重新连接".to_string())?
    };
    wait_snapshot(&buffer, seq, rev, timeout_ms)
}

pub fn write_local_shell(state: &AppState, id: &str, data: &str) -> Result<(), String> {
    let shells = state.local_shells.lock().map_err(|_| "终端列表已损坏")?;
    let handle = shells
        .get(id)
        .ok_or_else(|| "本地终端已经结束，请重新连接".to_string())?;
    let mut writer = handle
        .writer
        .lock()
        .map_err(|_| "本地终端已经结束，请重新连接".to_string())?;
    writer
        .write_all(data.as_bytes())
        .and_then(|_| writer.flush())
        .map_err(|e| format!("写入本机终端失败：{e}"))
}

pub fn resize_local_shell(state: &AppState, id: &str, cols: u32, rows: u32) -> Result<(), String> {
    let shells = state.local_shells.lock().map_err(|_| "终端列表已损坏")?;
    if let Some(handle) = shells.get(id) {
        if let Ok(master) = handle.master.lock() {
            let _ = master.resize(PtySize {
                rows: rows.clamp(6, 200) as u16,
                cols: cols.clamp(20, 400) as u16,
                pixel_width: 0,
                pixel_height: 0,
            });
        }
    }
    Ok(())
}

pub fn close_local_shell(state: &AppState, id: &str) {
    let handle = state
        .local_shells
        .lock()
        .ok()
        .and_then(|mut shells| shells.remove(id));
    if let Some(handle) = handle {
        if let Ok(mut child) = handle.child.lock() {
            let _ = child.kill();
        }
        let (lock, condvar) = &*handle.buffer;
        if let Ok(mut buffer) = lock.lock() {
            buffer.closed = true;
        }
        condvar.notify_all();
    }
}

pub fn write_shell(state: &AppState, id: &str, data: &str) -> Result<(), String> {
    let sender = {
        let shells = state.shells.lock().map_err(|_| "终端列表已损坏")?;
        shells
            .get(id)
            .map(|handle| handle.input.lock().ok().map(|sender| sender.clone()))
            .flatten()
            .ok_or_else(|| "交互终端已经结束，请重新连接".to_string())?
    };
    sender
        .send(ShellCommand::Write(data.as_bytes().to_vec()))
        .map_err(|_| "交互终端已经结束，请重新连接".to_string())
}

pub fn resize_shell(state: &AppState, id: &str, cols: u32, rows: u32) -> Result<(), String> {
    let sender = {
        let shells = state.shells.lock().map_err(|_| "终端列表已损坏")?;
        shells
            .get(id)
            .map(|handle| handle.input.lock().ok().map(|sender| sender.clone()))
            .flatten()
    };
    if let Some(sender) = sender {
        let _ = sender.send(ShellCommand::Resize(cols.clamp(20, 400), rows.clamp(6, 200)));
    }
    Ok(())
}

pub fn close_shell(state: &AppState, id: &str) {
    let handle = state
        .shells
        .lock()
        .ok()
        .and_then(|mut shells| shells.remove(id));
    if let Some(handle) = handle {
        if let Ok(sender) = handle.input.lock() {
            let _ = sender.send(ShellCommand::Close);
        }
        let (lock, condvar) = &*handle.buffer;
        if let Ok(mut buffer) = lock.lock() {
            buffer.closed = true;
        }
        condvar.notify_all();
    }
}

pub fn disconnect(state: &AppState, id: &str) {
    close_shell(state, id);
    if let Ok(mut inputs) = state.inputs.lock() {
        inputs.remove(id);
    }
    if let Ok(mut sessions) = state.sessions.lock() {
        sessions.remove(id);
    }
}

pub fn remember_input(state: &AppState, input: &ConnectInput) {
    if let Ok(mut inputs) = state.inputs.lock() {
        inputs.insert(input.id.clone(), input.clone());
    }
}

/// A session that has been idle past the server's timeout can still be in the
/// map while its TCP socket is gone. `keepalive_send` is the cheapest probe:
/// it fails immediately on a dead socket. The UI polls this to turn the tab
/// from green to disconnected instead of lying about the state.
pub fn session_state(state: &AppState, id: &str) -> Result<bool, String> {
    let sessions = state.sessions.lock().map_err(|_| "会话列表已损坏")?;
    let session = sessions
        .get(id)
        .ok_or_else(|| "连接未建立或已关闭，请重新连接".to_string())?;
    if !session.authenticated() {
        return Ok(false);
    }
    let previous = session.timeout();
    // A keepalive write can sit in the socket buffer after the peer vanished.
    // Opening a channel and closing it forces a round trip; a short timeout
    // keeps the status probe from hanging when the network is black-holed.
    session.set_timeout(2_000);
    let alive = match session.channel_session() {
        Ok(mut channel) => {
            let _ = channel.close();
            true
        }
        Err(_) => false,
    };
    session.set_timeout(previous);
    Ok(alive)
}

/// Open an SFTP channel, rebuilding the SSH session once if the cached one has
/// gone away. This is the fix for “无法打开 SFTP 通道：[Session(-21)] Unable to
/// startup channel” after a transfer tab sits idle: the first click reconnects
/// and completes instead of surfacing a channel error.
fn sftp_for(state: &AppState, id: &str) -> Result<Sftp, String> {
    let input = state
        .inputs
        .lock()
        .map_err(|_| "连接信息已损坏")?
        .get(id)
        .cloned();
    {
        let sessions = state.sessions.lock().map_err(|_| "会话列表已损坏")?;
        if let Some(session) = sessions.get(id) {
            if let Ok(sftp) = session.sftp() {
                return Ok(sftp);
            }
        }
    }
    let input = input.ok_or_else(|| "连接信息已丢失，请重新连接".to_string())?;
    let (session, _info) = connect(&input)?;
    let sftp = session
        .sftp()
        .map_err(|e| describe(e, "无法打开 SFTP 通道"))?;
    state
        .sessions
        .lock()
        .map_err(|_| "会话列表已损坏")?
        .insert(id.to_string(), session);
    Ok(sftp)
}

fn display_local_path(path: &Path) -> String {
    let value = path.to_string_lossy().into_owned();
    // `fs::canonicalize` on Windows returns \\?\C:\… or \\?\UNC\server\share;
    // those are right for the OS but wrong for a breadcrumb.
    if let Some(rest) = value.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{rest}");
    }
    if let Some(rest) = value.strip_prefix(r"\\?\") {
        return rest.to_string();
    }
    value
}

fn remote_home(sftp: &Sftp) -> String {
    sftp.realpath(Path::new("."))
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| "/".into())
}

fn resolve_remote(sftp: &Sftp, input: &str) -> String {
    let trimmed = input.trim();
    let home = remote_home(sftp);
    if trimmed.is_empty() || trimmed == "~" {
        return home;
    }
    if let Some(rest) = trimmed.strip_prefix("~/") {
        return format!("{}/{}", home.trim_end_matches('/'), rest);
    }
    if trimmed.starts_with('/') {
        return trimmed.to_string();
    }
    format!("{}/{}", home.trim_end_matches('/'), trimmed)
}

fn kind_from_mode(mode: u32) -> &'static str {
    match mode & 0o170000 {
        0o040000 => "dir",
        0o120000 => "link",
        _ => "file",
    }
}

fn sftp_file_item(path: PathBuf, stat: &ssh2::FileStat) -> FileItem {
    let mode = stat.perm.unwrap_or(0);
    FileItem {
        name: path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| path.to_string_lossy().into_owned()),
        path: path.to_string_lossy().into_owned(),
        kind: kind_from_mode(mode).into(),
        size: stat.size.unwrap_or(0),
        modified_ms: stat.mtime.unwrap_or(0).saturating_mul(1000),
        permission: format!("{:03o}", mode & 0o777),
        owner: stat
            .uid
            .map(|uid| uid.to_string())
            .unwrap_or_else(|| "-".into()),
    }
}

pub fn list_remote(state: &AppState, id: &str, path: &str) -> Result<DirListing, String> {
    let sftp = sftp_for(state, id)?;
    let resolved = resolve_remote(&sftp, path);
    let mut dir = sftp
        .opendir(Path::new(&resolved))
        .map_err(|e| describe(e, &format!("无法打开目录 {resolved}")))?;
    let mut items = Vec::new();
    while let Ok((item_path, stat)) = dir.readdir() {
        let name = item_path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        if name == "." || name == ".." || name.is_empty() {
            continue;
        }
        // `readdir` may return names relative to the opened directory. Build an
        // absolute child path so the file pane can navigate into it.
        let full = format!("{}/{}", resolved.trim_end_matches('/'), name);
        items.push(sftp_file_item(PathBuf::from(full), &stat));
    }
    items.sort_by(|a, b| {
        let ad = a.kind == "dir";
        let bd = b.kind == "dir";
        bd.cmp(&ad)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(DirListing { path: resolved, entries: items })
}

pub fn list_local(input: &str) -> Result<DirListing, String> {
    let path = expand_local(input);
    let resolved = fs::canonicalize(&path).unwrap_or(path.clone());
    let read = fs::read_dir(&resolved).map_err(|e| describe(e, &format!("无法打开目录 {}", resolved.display())))?;
    let mut items = Vec::new();
    for entry in read.flatten() {
        let path = entry.path();
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        #[cfg(unix)]
        let (mode, owner) = {
            use std::os::unix::fs::MetadataExt;
            (meta.mode(), meta.uid().to_string())
        };
        #[cfg(not(unix))]
        let (mode, owner): (u32, String) = (if meta.is_dir() { 0o040755 } else { 0o100644 }, "-".into());
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|m| m.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        items.push(FileItem {
            name: entry.file_name().to_string_lossy().into_owned(),
            path: display_local_path(&path),
            kind: kind_from_mode(mode).into(),
            size: if mode & 0o170000 == 0o040000 { 0 } else { meta.len() },
            modified_ms,
            permission: format!("{:03o}", mode & 0o777),
            owner,
        });
    }
    items.sort_by(|a, b| {
        let ad = a.kind == "dir";
        let bd = b.kind == "dir";
        bd.cmp(&ad)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(DirListing {
        path: display_local_path(&resolved),
        entries: items,
    })
}


fn ensure_remote_dir(sftp: &Sftp, path: &Path) -> Result<(), String> {
    if path.as_os_str().is_empty() || path == Path::new("/") {
        return Ok(());
    }
    if sftp.stat(path).is_ok() {
        return Ok(());
    }
    if let Some(parent) = path.parent() {
        ensure_remote_dir(sftp, parent)?;
    }
    match sftp.mkdir(path, 0o755) {
        Ok(()) => Ok(()),
        Err(_) if sftp.stat(path).is_ok() => Ok(()),
        Err(e) => Err(describe(e, &format!("无法创建远端目录 {}", path.display()))),
    }
}

fn upload_path(sftp: &Sftp, local: &Path, remote: &Path) -> Result<u64, String> {
    let meta = fs::metadata(local).map_err(|e| describe(e, &format!("无法读取 {}", local.display())))?;
    if meta.is_dir() {
        ensure_remote_dir(sftp, remote)?;
        let mut total = 0;
        for entry in fs::read_dir(local).map_err(|e| e.to_string())?.flatten() {
            total += upload_path(sftp, &entry.path(), &remote.join(entry.file_name()))?;
        }
        return Ok(total);
    }
    if let Some(parent) = remote.parent() {
        ensure_remote_dir(sftp, parent)?;
    }
    let mut source = fs::File::open(local).map_err(|e| describe(e, &format!("无法打开 {}", local.display())))?;
    let mut target = sftp
        .create(remote)
        .map_err(|e| describe(e, &format!("无法写入远端 {}", remote.display())))?;
    let copied = std::io::copy(&mut source, &mut target).map_err(|e| describe(e, "上传中断"))?;
    let _ = target.flush();
    Ok(copied)
}

fn download_path(sftp: &Sftp, remote: &Path, local: &Path) -> Result<u64, String> {
    let stat = sftp
        .stat(remote)
        .map_err(|e| describe(e, &format!("无法读取远端 {}", remote.display())))?;
    let mode = stat.perm.unwrap_or(0);
    if kind_from_mode(mode) == "dir" {
        fs::create_dir_all(local).map_err(|e| describe(e, &format!("无法创建 {}", local.display())))?;
        let mut dir = sftp
            .opendir(remote)
            .map_err(|e| describe(e, &format!("无法打开远端 {}", remote.display())))?;
        let mut total = 0;
        while let Ok((item, st)) = dir.readdir() {
            let name = item
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            if name == "." || name == ".." || name.is_empty() {
                continue;
            }
            let child_mode = st.perm.unwrap_or(0);
            if kind_from_mode(child_mode) == "dir" {
                total += download_path(sftp, &item, &local.join(&name))?;
            } else {
                let mut source = sftp
                    .open(&item)
                    .map_err(|e| describe(e, &format!("无法读取远端 {}", item.display())))?;
                let mut target = fs::File::create(local.join(&name))
                    .map_err(|e| describe(e, &format!("无法创建 {}", local.join(&name).display())))?;
                total += std::io::copy(&mut source, &mut target).map_err(|e| describe(e, "下载中断"))?;
            }
        }
        return Ok(total);
    }
    if let Some(parent) = local.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let mut source = sftp
        .open(remote)
        .map_err(|e| describe(e, &format!("无法读取远端 {}", remote.display())))?;
    let mut target = fs::File::create(local)
        .map_err(|e| describe(e, &format!("无法创建 {}", local.display())))?;
    let copied = std::io::copy(&mut source, &mut target).map_err(|e| describe(e, "下载中断"))?;
    Ok(copied)
}

pub fn upload(state: &AppState, id: &str, local_path: &str, remote_path: &str) -> Result<u64, String> {
    let sftp = sftp_for(state, id)?;
    let remote = resolve_remote(&sftp, remote_path);
    upload_path(&sftp, &expand_local(local_path), Path::new(&remote))
}

pub fn download(state: &AppState, id: &str, remote_path: &str, local_path: &str) -> Result<u64, String> {
    let sftp = sftp_for(state, id)?;
    let remote = resolve_remote(&sftp, remote_path);
    download_path(&sftp, Path::new(&remote), &expand_local(local_path))
}

pub fn mkdir_local(path: &str) -> Result<(), String> {
    fs::create_dir_all(expand_local(path)).map_err(|e| describe(e, "无法创建目录"))
}

pub fn mkdir_remote(state: &AppState, id: &str, path: &str) -> Result<(), String> {
    let sftp = sftp_for(state, id)?;
    let resolved = resolve_remote(&sftp, path);
    sftp.mkdir(Path::new(&resolved), 0o755)
        .map_err(|e| describe(e, &format!("无法创建 {}", resolved)))
}

pub fn delete_local(path: &str) -> Result<(), String> {
    let target = expand_local(path);
    let meta = fs::symlink_metadata(&target).map_err(|e| describe(e, "无法读取目标"))?;
    if meta.is_dir() {
        fs::remove_dir_all(&target).map_err(|e| describe(e, "无法删除目录"))
    } else {
        fs::remove_file(&target).map_err(|e| describe(e, "无法删除文件"))
    }
}

pub fn delete_remote(state: &AppState, id: &str, path: &str) -> Result<(), String> {
    let sftp = sftp_for(state, id)?;
    let resolved = resolve_remote(&sftp, path);
    let stat = sftp
        .stat(Path::new(&resolved))
        .map_err(|e| describe(e, &format!("无法读取 {resolved}")))?;
    if kind_from_mode(stat.perm.unwrap_or(0)) == "dir" {
        sftp.rmdir(Path::new(&resolved))
            .map_err(|e| describe(e, &format!("无法删除 {resolved}")))
    } else {
        sftp.unlink(Path::new(&resolved))
            .map_err(|e| describe(e, &format!("无法删除 {resolved}")))
    }
}

pub fn local_home() -> String {
    display_local_path(&home_dir())
}


pub fn exec_local(command: &str) -> Result<ExecResult, String> {
    let start = Instant::now();
    #[cfg(windows)]
    let output = std::process::Command::new("cmd")
        .arg("/C")
        .arg(command)
        .hide_console()
        .output();
    #[cfg(not(windows))]
    let output = std::process::Command::new("sh")
        .arg("-c")
        .arg(command)
        .hide_console()
        .output();
    let output = output.map_err(|e| describe(e, "无法启动本机 Shell"))?;
    Ok(ExecResult {
        stdout: decode_output(&output.stdout),
        stderr: decode_output(&output.stderr),
        exit_code: output.status.code().unwrap_or(-1),
        duration_ms: start.elapsed().as_millis() as u64,
    })
}


/// Run the configured DSH headless command, feeding the terminal excerpt on
/// stdin so long logs and quotes never reach a shell command line. The child is
/// killed when the timeout expires.
pub fn analyze_with_dsh(text: &str, command: &str, timeout_secs: u64) -> Result<AiAnalyzeResult, String> {
    const MAX_OUTPUT: usize = 2 * 1024 * 1024;
    let command = command.trim();
    if command.is_empty() {
        return Err("请先在设置里填写 DSH 无头模式命令".into());
    }
    if text.trim().is_empty() {
        return Err("没有可分析的终端内容".into());
    }
    let timeout = timeout_secs.clamp(20, 900);
    let start = Instant::now();

    #[cfg(windows)]
    let mut child = std::process::Command::new("cmd")
        .arg("/C")
        .arg(command)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .hide_console()
        .spawn()
        .map_err(|error| describe(error, "无法启动 AI 分析命令"))?;
    #[cfg(not(windows))]
    let mut child = std::process::Command::new("sh")
        .arg("-c")
        .arg(command)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .hide_console()
        .spawn()
        .map_err(|error| describe(error, "无法启动 AI 分析命令"))?;

    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(text.as_bytes());
    }

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let out_reader = std::thread::spawn(move || {
        let mut buffer = Vec::new();
        if let Some(mut reader) = stdout {
            let _ = reader.by_ref().take(MAX_OUTPUT as u64).read_to_end(&mut buffer);
        }
        buffer
    });
    let err_reader = std::thread::spawn(move || {
        let mut buffer = Vec::new();
        if let Some(mut reader) = stderr {
            let _ = reader.by_ref().take(MAX_OUTPUT as u64).read_to_end(&mut buffer);
        }
        buffer
    });

    let mut timed_out = false;
    let mut exit_code = -1;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                exit_code = status.code().unwrap_or(-1);
                break;
            }
            Ok(None) => {
                if start.elapsed() >= Duration::from_secs(timeout) {
                    timed_out = true;
                    let _ = child.kill();
                    let _ = child.wait();
                    break;
                }
                std::thread::sleep(Duration::from_millis(80));
            }
            Err(error) => return Err(describe(error, "等待 AI 分析失败")),
        }
    }

    let stdout = out_reader.join().unwrap_or_default();
    let stderr = err_reader.join().unwrap_or_default();
    if timed_out {
        return Err(format!("AI 分析超过 {timeout} 秒，已中止"));
    }
    let answer = decode_output(&stdout);
    if answer.trim().is_empty() {
        let error = decode_output(&stderr);
        return Err(if error.trim().is_empty() {
            format!("AI 分析命令退出（code {exit_code}），没有返回内容")
        } else {
            error
        });
    }
    Ok(AiAnalyzeResult {
        text: answer,
        stderr: decode_output(&stderr).chars().take(4000).collect(),
        exit_code,
        duration_ms: start.elapsed().as_millis() as u64,
    })
}

/* ------------------------------------------------------------------ */
/* Telnet (plain TCP + IAC negotiation)                                */
/* ------------------------------------------------------------------ */

const IAC: u8 = 255;
const DONT: u8 = 254;
const DO: u8 = 253;
const WONT: u8 = 252;
const WILL: u8 = 251;
const SB: u8 = 250;
const SE: u8 = 240;
const TTYPE: u8 = 24;
const NAWS: u8 = 31;

struct TelnetParser {
    pending: Vec<u8>,
}

fn telnet_naws(stream: &mut TcpStream, cols: u32, rows: u32) {
    let w = cols.clamp(1, 65535) as u16;
    let h = rows.clamp(1, 65535) as u16;
    let _ = stream.write_all(&[
        IAC, SB, NAWS, (w >> 8) as u8, (w & 0xff) as u8, (h >> 8) as u8, (h & 0xff) as u8, IAC, SE,
    ]);
}

fn telnet_negotiate(stream: &mut TcpStream, cols: u32, rows: u32) {
    let _ = stream.write_all(&[
        IAC, WILL, TTYPE,
        IAC, WILL, NAWS,
        IAC, WILL, 3,
        IAC, DO, 3,
    ]);
    telnet_naws(stream, cols, rows);
}

impl TelnetParser {
    fn filter(&mut self, stream: &mut TcpStream, chunk: &[u8], cols: u32, rows: u32) -> Vec<u8> {
        let mut data = std::mem::take(&mut self.pending);
        data.extend_from_slice(chunk);
        let mut out = Vec::with_capacity(data.len());
        let mut i = 0usize;
        while i < data.len() {
            let byte = data[i];
            if byte != IAC {
                out.push(byte);
                i += 1;
                continue;
            }
            if i + 1 >= data.len() {
                break;
            }
            let command = data[i + 1];
            if command == IAC {
                out.push(IAC);
                i += 2;
                continue;
            }
            if command == SB {
                let mut end = None;
                let mut j = i + 2;
                while j + 1 < data.len() {
                    if data[j] == IAC && data[j + 1] == SE {
                        end = Some(j);
                        break;
                    }
                    j += 1;
                }
                let Some(end) = end else { break };
                let option = data.get(i + 2).copied().unwrap_or(0);
                if option == TTYPE && data.get(i + 3) == Some(&1) {
                    let mut reply = vec![IAC, SB, TTYPE, 0];
                    reply.extend_from_slice(b"xterm-256color");
                    reply.extend_from_slice(&[IAC, SE]);
                    let _ = stream.write_all(&reply);
                }
                i = end + 2;
                continue;
            }
            if command == WILL || command == WONT || command == DO || command == DONT {
                if i + 2 >= data.len() {
                    break;
                }
                let option = data[i + 2];
                let reply: Option<[u8; 3]> = match command {
                    DO => {
                        if option == TTYPE {
                            let mut reply = vec![IAC, SB, TTYPE, 0];
                            reply.extend_from_slice(b"xterm-256color");
                            reply.extend_from_slice(&[IAC, SE]);
                            let _ = stream.write_all(&reply);
                            None
                        } else if option == NAWS {
                            telnet_naws(stream, cols, rows);
                            None
                        } else if option == 3 {
                            Some([IAC, WILL, option])
                        } else {
                            Some([IAC, WONT, option])
                        }
                    }
                    WILL => Some([IAC, DO, option]),
                    _ => None,
                };
                if let Some(reply) = reply {
                    let _ = stream.write_all(&reply);
                }
                i += 3;
                continue;
            }
            /* Two-byte commands (NOP, GA, AYT…) carry no text. */
            i += 2;
        }
        self.pending = data.split_off(i.min(data.len()));
        out
    }
}

pub fn open_telnet(
    state: &AppState,
    id: &str,
    host: &str,
    port: u16,
    cols: u32,
    rows: u32,
) -> Result<(), String> {
    {
        let channels = state.telnet.lock().map_err(|_| "Telnet 列表已损坏")?;
        if let Some(handle) = channels.get(id) {
            let (lock, _) = &*handle.buffer;
            if let Ok(buffer) = lock.lock() {
                if !buffer.closed {
                    return Ok(());
                }
            }
        }
    }
    let address = format!("{}:{}", host.trim(), port);
    let addrs: Vec<_> = address
        .to_socket_addrs()
        .map_err(|e| describe(e, "无法解析 Telnet 主机地址"))?
        .collect();
    let mut last_err = String::new();
    let mut stream = None;
    for addr in addrs {
        match TcpStream::connect_timeout(&addr, Duration::from_secs(15)) {
            Ok(value) => {
                stream = Some(value);
                break;
            }
            Err(error) => last_err = error.to_string(),
        }
    }
    let mut writer = stream.ok_or_else(|| format!("Telnet 连接 {address} 失败：{last_err}"))?;
    let _ = writer.set_nodelay(true);
    let _ = writer.set_read_timeout(Some(Duration::from_millis(250)));
    let mut reader = writer
        .try_clone()
        .map_err(|e| format!("Telnet 连接失败：{e}"))?;
    let width = cols.clamp(20, 400);
    let height = rows.clamp(6, 200);
    telnet_negotiate(&mut writer, width, height);

    let buffer = Arc::new((Mutex::new(ShellBuffer::default()), Condvar::new()));
    let shared = Arc::clone(&buffer);
    let cols_shared = Arc::new(Mutex::new(width));
    let rows_shared = Arc::new(Mutex::new(height));
    let cols_reader = Arc::clone(&cols_shared);
    let rows_reader = Arc::clone(&rows_shared);
    std::thread::spawn(move || {
        let mut parser = TelnetParser { pending: Vec::new() };
        let mut chunk = [0u8; 8192];
        loop {
            match reader.read(&mut chunk) {
                Ok(0) => break,
                Ok(read) => {
                    let cols = cols_reader.lock().map(|v| *v).unwrap_or(width);
                    let rows = rows_reader.lock().map(|v| *v).unwrap_or(height);
                    let text = parser.filter(&mut reader, &chunk[..read], cols, rows);
                    if text.is_empty() {
                        continue;
                    }
                    let (lock, condvar) = &*shared;
                    if let Ok(mut buffer) = lock.lock() {
                        feed_shell(&mut buffer, &text);
                    }
                    condvar.notify_all();
                }
                Err(ref error)
                    if error.kind() == std::io::ErrorKind::WouldBlock
                        || error.kind() == std::io::ErrorKind::TimedOut => {}
                Err(ref error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
        let (lock, condvar) = &*shared;
        if let Ok(mut buffer) = lock.lock() {
            buffer.closed = true;
        }
        condvar.notify_all();
    });

    let mut channels = state.telnet.lock().map_err(|_| "Telnet 列表已损坏")?;
    channels.insert(
        id.to_string(),
        TelnetHandle {
            writer: Mutex::new(writer),
            buffer,
            cols: cols_shared,
            rows: rows_shared,
        },
    );
    Ok(())
}

pub fn read_telnet(
    state: &AppState,
    id: &str,
    seq: u64,
    rev: u64,
    timeout_ms: u64,
) -> Result<ShellRead, String> {
    let buffer = {
        let channels = state.telnet.lock().map_err(|_| "Telnet 列表已损坏")?;
        channels
            .get(id)
            .map(|handle| Arc::clone(&handle.buffer))
            .ok_or_else(|| "Telnet 会话没有启动，请重新连接".to_string())?
    };
    wait_snapshot(&buffer, seq, rev, timeout_ms)
}

pub fn write_telnet(state: &AppState, id: &str, data: &str) -> Result<(), String> {
    let channels = state.telnet.lock().map_err(|_| "Telnet 列表已损坏")?;
    let handle = channels
        .get(id)
        .ok_or_else(|| "Telnet 会话已经结束，请重新连接".to_string())?;
    let mut writer = handle
        .writer
        .lock()
        .map_err(|_| "Telnet 会话已经结束，请重新连接".to_string())?;
    // Telnet wants CRLF on the wire; the composer sends a bare CR.
    let mut out = Vec::with_capacity(data.len() + 8);
    let bytes = data.as_bytes();
    for (index, byte) in bytes.iter().enumerate() {
        if *byte == b'\r' && bytes.get(index + 1) != Some(&b'\n') {
            out.extend_from_slice(b"\r\n");
        } else {
            out.push(*byte);
        }
    }
    writer
        .write_all(&out)
        .map_err(|e| format!("写入 Telnet 失败：{e}"))
}

pub fn resize_telnet(state: &AppState, id: &str, cols: u32, rows: u32) -> Result<(), String> {
    let channels = state.telnet.lock().map_err(|_| "Telnet 列表已损坏")?;
    if let Some(handle) = channels.get(id) {
        let width = cols.clamp(20, 400);
        let height = rows.clamp(6, 200);
        if let Ok(mut value) = handle.cols.lock() {
            *value = width;
        }
        if let Ok(mut value) = handle.rows.lock() {
            *value = height;
        }
        if let Ok(mut writer) = handle.writer.lock() {
            telnet_naws(&mut writer, width, height);
        }
    }
    Ok(())
}

pub fn close_telnet(state: &AppState, id: &str) {
    let handle = state
        .telnet
        .lock()
        .ok()
        .and_then(|mut channels| channels.remove(id));
    if let Some(handle) = handle {
        if let Ok(writer) = handle.writer.lock() {
            let _ = writer.shutdown(std::net::Shutdown::Both);
        }
        let (lock, condvar) = &*handle.buffer;
        if let Ok(mut buffer) = lock.lock() {
            buffer.closed = true;
        }
        condvar.notify_all();
    }
}

pub fn telnet_state(state: &AppState, id: &str) -> Result<bool, String> {
    let channels = state.telnet.lock().map_err(|_| "Telnet 列表已损坏")?;
    let handle = channels
        .get(id)
        .ok_or_else(|| "Telnet 会话没有启动，请重新连接".to_string())?;
    let (lock, _) = &*handle.buffer;
    let closed = lock.lock().map(|buffer| buffer.closed).unwrap_or(true);
    Ok(!closed)
}
