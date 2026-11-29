use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use ssh2::{ExtendedData, Session, Sftp};
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, UNIX_EPOCH};

#[derive(Default)]
pub struct AppState {
    pub sessions: Mutex<HashMap<String, Session>>,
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

pub fn disconnect(state: &AppState, id: &str) {
    if let Ok(mut sessions) = state.sessions.lock() {
        sessions.remove(id);
    }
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
    let sessions = state.sessions.lock().map_err(|_| "会话列表已损坏")?;
    let session = sessions
        .get(id)
        .ok_or_else(|| "连接未建立或已关闭，请重新连接".to_string())?;
    let sftp = session.sftp().map_err(|e| describe(e, "无法打开 SFTP 通道"))?;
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
            path: path.to_string_lossy().into_owned(),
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
        path: resolved.to_string_lossy().into_owned(),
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
    let sessions = state.sessions.lock().map_err(|_| "会话列表已损坏")?;
    let session = sessions
        .get(id)
        .ok_or_else(|| "连接未建立或已关闭，请重新连接".to_string())?;
    let sftp = session.sftp().map_err(|e| describe(e, "无法打开 SFTP 通道"))?;
    let remote = resolve_remote(&sftp, remote_path);
    upload_path(&sftp, &expand_local(local_path), Path::new(&remote))
}

pub fn download(state: &AppState, id: &str, remote_path: &str, local_path: &str) -> Result<u64, String> {
    let sessions = state.sessions.lock().map_err(|_| "会话列表已损坏")?;
    let session = sessions
        .get(id)
        .ok_or_else(|| "连接未建立或已关闭，请重新连接".to_string())?;
    let sftp = session.sftp().map_err(|e| describe(e, "无法打开 SFTP 通道"))?;
    let remote = resolve_remote(&sftp, remote_path);
    download_path(&sftp, Path::new(&remote), &expand_local(local_path))
}

pub fn mkdir_local(path: &str) -> Result<(), String> {
    fs::create_dir_all(expand_local(path)).map_err(|e| describe(e, "无法创建目录"))
}

pub fn mkdir_remote(state: &AppState, id: &str, path: &str) -> Result<(), String> {
    let sessions = state.sessions.lock().map_err(|_| "会话列表已损坏")?;
    let session = sessions
        .get(id)
        .ok_or_else(|| "连接未建立或已关闭，请重新连接".to_string())?;
    let sftp = session.sftp().map_err(|e| describe(e, "无法打开 SFTP 通道"))?;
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
    let sessions = state.sessions.lock().map_err(|_| "会话列表已损坏")?;
    let session = sessions
        .get(id)
        .ok_or_else(|| "连接未建立或已关闭，请重新连接".to_string())?;
    let sftp = session.sftp().map_err(|e| describe(e, "无法打开 SFTP 通道"))?;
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
    home_dir().to_string_lossy().into_owned()
}


pub fn exec_local(command: &str) -> Result<ExecResult, String> {
    let start = Instant::now();
    #[cfg(windows)]
    let output = std::process::Command::new("cmd")
        .arg("/C")
        .arg(command)
        .output();
    #[cfg(not(windows))]
    let output = std::process::Command::new("sh").arg("-c").arg(command).output();
    let output = output.map_err(|e| describe(e, "无法启动本机 Shell"))?;
    Ok(ExecResult {
        stdout: decode_output(&output.stdout),
        stderr: decode_output(&output.stderr),
        exit_code: output.status.code().unwrap_or(-1),
        duration_ms: start.elapsed().as_millis() as u64,
    })
}

