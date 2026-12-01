#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! DebugInSSH local companion.
//!
//! The browser cannot open a raw SSH connection, so this small native program
//! (no Node, no npm) serves the built web app and the SSH/SFTP bridge on
//! 127.0.0.1. Double-click it once and the web version works; it registers a
//! per-user autostart entry so later sessions need no terminal or command.

#[path = "../../src-tauri/src/ssh.rs"]
mod ssh;

use include_dir::{include_dir, Dir};
use percent_encoding::percent_decode_str;
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tiny_http::{Header, Method, Request, Response, Server};

/* Issue #39: the release binary has no console, so child processes must not
   allocate one (Windows otherwise flashes an empty terminal per spawn). */
#[cfg(windows)]
trait HideConsole {
    fn hide_console(&mut self) -> &mut Self;
}

#[cfg(windows)]
impl HideConsole for Command {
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
impl HideConsole for Command {
    fn hide_console(&mut self) -> &mut Self {
        self
    }
}

static DIST: Dir<'_> = include_dir!("../dist");
const VERSION: &str = env!("CARGO_PKG_VERSION");
const DEFAULT_PORT: u16 = 17822;
const APP_ORIGIN: &str = "https://moonriverheart.github.io";

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut port = std::env::var("DEBUGINSSH_PORT")
        .ok()
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(DEFAULT_PORT);
    let mut open = true;
    let mut serve = false;
    let mut launch = false;
    let mut install = false;
    let mut uninstall = false;
    for arg in &args {
        match arg.as_str() {
            "--no-open" => open = false,
            "--serve" => serve = true,
            "--launch" => launch = true,
            "--install" => install = true,
            "--uninstall" => uninstall = true,
            "--help" | "-h" => {
                print_help();
                return;
            }
            _ => {
                if let Some(value) = arg.strip_prefix("--port=") {
                    if let Ok(parsed) = value.parse::<u16>() {
                        if parsed > 0 {
                            port = parsed;
                        }
                    }
                }
            }
        }
    }

    if uninstall {
        uninstall_local();
        stop_running(port);
        return;
    }

    // Every entry point except an explicit --serve/--launch keeps the helper
    // installed for the next login. A bare double-click also opens the page.
    if !serve && !launch {
        install = true;
    }
    if launch {
        open = false;
    }

    if let Err(error) = run(port, open, install, launch, serve) {
        log(&format!("fatal: {error}"));
        eprintln!("DebugInSSH 本地服务启动失败：{error}");
        std::process::exit(1);
    }
}

fn print_help() {
    println!(
        "DebugInSSH 本地服务 {VERSION}\n\n\
         双击直接使用；也可以带参数：\n\
           --no-open        启动后不打开浏览器\n\
           --serve          只运行服务（开机自启用）\n\
           --launch         由网页唤起时使用（不打开新标签）\n\
           --install        安装到用户目录并打开网页\n\
           --uninstall      取消开机启动和网页唤起，然后退出\n\
           --port=17822     指定端口\n"
    );
}

fn run(port: u16, open: bool, install: bool, launch: bool, _serve: bool) -> Result<(), String> {
    if install {
        ensure_installed()?;
        register_all()?;
    }
    if !launch {
        register_all().ok();
    }

    let url = format!("http://127.0.0.1:{port}/");
    if bridge_alive(port) {
        // Already running: just bring the page forward.
        if open {
            open_browser(&url);
        }
        return Ok(());
    }

    let server = Server::http(("127.0.0.1", port))
        .map_err(|error| format!("无法监听 127.0.0.1:{port}：{error}"))?;
    log(&format!("listening on {url} (version {VERSION})"));
    if open && !launch {
        thread::spawn({
            let url = url.clone();
            move || {
                thread::sleep(Duration::from_millis(250));
                open_browser(&url);
            }
        });
    }

    let state = Arc::new(ssh::AppState::default());
    for request in server.incoming_requests() {
        let state = Arc::clone(&state);
        let port = port;
        thread::spawn(move || handle(request, &state, port));
    }
    Ok(())
}

fn handle(mut request: Request, state: &Arc<ssh::AppState>, port: u16) {
    let origin = header(&request, "Origin");
    let allowed = origin_allowed(origin.as_deref());
    let url = request.url().to_string();
    let path = url.split('?').next().unwrap_or("/").to_string();

    if request.method() == &Method::Options {
        let mut response = Response::empty(204);
        cors(&mut response, origin.as_deref(), allowed);
        let _ = request.respond(response);
        return;
    }

    if path.starts_with("/api/") {
        if !allowed || !host_allowed(header(&request, "Host").as_deref()) {
            send_json(request, 403, &json!({ "error": "这个网页来源没有被本地服务允许" }), origin.as_deref(), allowed);
            return;
        }
        let route = path.trim_start_matches("/api/");
        if route == "health" {
            send_json(
                request,
                200,
                &json!({
                    "ok": true,
                    "app": "debuginssh-local",
                    "version": VERSION,
                    "ssh": true,
                    "sftp": true,
                    "shell": true,
                    "localShell": true,
                    "telnet": true,
                    "ai": true,
                    "platform": std::env::consts::OS,
                    "native": true
                }),
                origin.as_deref(),
                allowed,
            );
            return;
        }
        if route == "shutdown" || route == "uninstall" {
            if route == "uninstall" {
                uninstall_local();
            }
            send_json(request, 200, &json!({ "ok": true }), origin.as_deref(), allowed);
            thread::spawn(|| {
                thread::sleep(Duration::from_millis(280));
                std::process::exit(0);
            });
            return;
        }
        let mut body = String::new();
        if request
            .as_reader()
            .take(1_048_576)
            .read_to_string(&mut body)
            .is_err()
        {
            send_json(request, 400, &json!({ "error": "请求内容读取失败" }), origin.as_deref(), allowed);
            return;
        }
        let value: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
        match dispatch(route, &value, state) {
            Ok(result) => send_json(request, 200, &result, origin.as_deref(), allowed),
            Err(error) => send_json(request, 400, &json!({ "error": error }), origin.as_deref(), allowed),
        }
        return;
    }

    serve_static(request, &path, origin.as_deref(), allowed, port);
}

fn dispatch(route: &str, body: &Value, state: &Arc<ssh::AppState>) -> Result<Value, String> {
    match route {
        "connect" => {
            let input: ssh::ConnectInput = parse_input(body)?;
            let (session, info) = ssh::connect(&input)?;
            let mut sessions = state.sessions.lock().map_err(|_| "会话列表已损坏")?;
            sessions.insert(input.id.clone(), session);
            drop(sessions);
            ssh::remember_input(state, &input);
            Ok(serde_json::to_value(info).map_err(|error| error.to_string())?)
        }
        "test" => {
            let input: ssh::ConnectInput = parse_input(body)?;
            let (_session, info) = ssh::connect(&input)?;
            Ok(serde_json::to_value(info).map_err(|error| error.to_string())?)
        }
        "exec" => {
            let result = ssh::exec(state, string(body, "id").as_str(), string(body, "command").as_str())?;
            Ok(serde_json::to_value(result).map_err(|error| error.to_string())?)
        }
        "shell/open" => {
            let cols = body.get("cols").and_then(Value::as_u64).unwrap_or(120) as u32;
            let rows = body.get("rows").and_then(Value::as_u64).unwrap_or(32) as u32;
            let result = ssh::open_shell(state, string(body, "id").as_str(), cols, rows)?;
            Ok(serde_json::to_value(result).map_err(|error| error.to_string())?)
        }
        "shell/read" => {
            let seq = body.get("seq").and_then(Value::as_u64).unwrap_or(0);
            let rev = body.get("rev").and_then(Value::as_u64).unwrap_or(0);
            let timeout = body.get("timeout").and_then(Value::as_u64).unwrap_or(20_000);
            let result = ssh::read_shell(
                state,
                string(body, "id").as_str(),
                seq,
                rev,
                timeout,
            )?;
            Ok(serde_json::to_value(result).map_err(|error| error.to_string())?)
        }
        "shell/write" => {
            ssh::write_shell(state, string(body, "id").as_str(), string(body, "data").as_str())?;
            Ok(json!({ "ok": true }))
        }
        "shell/resize" => {
            let cols = body.get("cols").and_then(Value::as_u64).unwrap_or(120) as u32;
            let rows = body.get("rows").and_then(Value::as_u64).unwrap_or(32) as u32;
            ssh::resize_shell(state, string(body, "id").as_str(), cols, rows)?;
            Ok(json!({ "ok": true }))
        }
        "shell/close" => {
            ssh::close_shell(state, string(body, "id").as_str());
            Ok(json!({ "ok": true }))
        }
        "session/state" => {
            let id = string(body, "id");
            let connected = ssh::session_state(state, id.as_str()).unwrap_or(false);
            let shell = state
                .shells
                .lock()
                .map(|values| values.contains_key(&id))
                .unwrap_or(false);
            Ok(json!({ "connected": connected, "shell": shell }))
        }
        "local/shell/open" => {
            let cols = body.get("cols").and_then(Value::as_u64).unwrap_or(120) as u32;
            let rows = body.get("rows").and_then(Value::as_u64).unwrap_or(32) as u32;
            let result = ssh::open_local_shell(state, string(body, "id").as_str(), cols, rows)?;
            Ok(serde_json::to_value(result).map_err(|error| error.to_string())?)
        }
        "local/shell/read" => {
            let seq = body.get("seq").and_then(Value::as_u64).unwrap_or(0);
            let rev = body.get("rev").and_then(Value::as_u64).unwrap_or(0);
            let timeout = body.get("timeout").and_then(Value::as_u64).unwrap_or(20_000);
            let result = ssh::read_local_shell(
                state,
                string(body, "id").as_str(),
                seq,
                rev,
                timeout,
            )?;
            Ok(serde_json::to_value(result).map_err(|error| error.to_string())?)
        }
        "local/shell/write" => {
            ssh::write_local_shell(state, string(body, "id").as_str(), string(body, "data").as_str())?;
            Ok(json!({ "ok": true }))
        }
        "local/shell/resize" => {
            let cols = body.get("cols").and_then(Value::as_u64).unwrap_or(120) as u32;
            let rows = body.get("rows").and_then(Value::as_u64).unwrap_or(32) as u32;
            ssh::resize_local_shell(state, string(body, "id").as_str(), cols, rows)?;
            Ok(json!({ "ok": true }))
        }
        "local/shell/close" => {
            ssh::close_local_shell(state, string(body, "id").as_str());
            Ok(json!({ "ok": true }))
        }
        "telnet/open" => {
            let cols = body.get("cols").and_then(Value::as_u64).unwrap_or(120) as u32;
            let rows = body.get("rows").and_then(Value::as_u64).unwrap_or(32) as u32;
            let port = body.get("port").and_then(Value::as_u64).unwrap_or(23) as u16;
            ssh::open_telnet(
                state,
                string(body, "id").as_str(),
                string(body, "host").as_str(),
                port,
                cols,
                rows,
            )?;
            Ok(json!({ "ok": true, "banner": "Telnet" }))
        }
        "telnet/read" => {
            let seq = body.get("seq").and_then(Value::as_u64).unwrap_or(0);
            let rev = body.get("rev").and_then(Value::as_u64).unwrap_or(0);
            let timeout = body.get("timeout").and_then(Value::as_u64).unwrap_or(20_000);
            let result = ssh::read_telnet(
                state,
                string(body, "id").as_str(),
                seq,
                rev,
                timeout,
            )?;
            Ok(serde_json::to_value(result).map_err(|error| error.to_string())?)
        }
        "telnet/write" => {
            ssh::write_telnet(state, string(body, "id").as_str(), string(body, "data").as_str())?;
            Ok(json!({ "ok": true }))
        }
        "telnet/resize" => {
            let cols = body.get("cols").and_then(Value::as_u64).unwrap_or(120) as u32;
            let rows = body.get("rows").and_then(Value::as_u64).unwrap_or(32) as u32;
            ssh::resize_telnet(state, string(body, "id").as_str(), cols, rows)?;
            Ok(json!({ "ok": true }))
        }
        "telnet/close" => {
            ssh::close_telnet(state, string(body, "id").as_str());
            Ok(json!({ "ok": true }))
        }
        "telnet/state" => {
            let id = string(body, "id");
            let connected = ssh::telnet_state(state, id.as_str()).unwrap_or(false);
            Ok(json!({ "connected": connected, "shell": true }))
        }
        "disconnect" => {
            let id = string(body, "id");
            ssh::disconnect(state, id.as_str());
            ssh::close_local_shell(state, id.as_str());
            ssh::close_telnet(state, id.as_str());
            Ok(json!({ "ok": true }))
        }
        "list" => {
            let result = ssh::list_remote(state, string(body, "id").as_str(), string(body, "path").as_str())?;
            Ok(serde_json::to_value(result).map_err(|error| error.to_string())?)
        }
        "local/list" => {
            let result = ssh::list_local(string(body, "path").as_str())?;
            Ok(serde_json::to_value(result).map_err(|error| error.to_string())?)
        }
        "local/home" => Ok(json!(ssh::local_home())),
        "local/exec" => {
            let result = ssh::exec_local(string(body, "command").as_str())?;
            Ok(serde_json::to_value(result).map_err(|error| error.to_string())?)
        }
        "ai/analyze" => {
            let timeout = body.get("timeoutSeconds").and_then(Value::as_u64).unwrap_or(180);
            let result = ssh::analyze_with_dsh(
                string(body, "text").as_str(),
                string(body, "command").as_str(),
                timeout,
            )?;
            Ok(serde_json::to_value(result).map_err(|error| error.to_string())?)
        }
        "local/mkdir" => {
            ssh::mkdir_local(string(body, "path").as_str())?;
            Ok(json!({ "ok": true }))
        }
        "local/delete" => {
            ssh::delete_local(string(body, "path").as_str())?;
            Ok(json!({ "ok": true }))
        }
        "mkdir" => {
            ssh::mkdir_remote(state, string(body, "id").as_str(), string(body, "path").as_str())?;
            Ok(json!({ "ok": true }))
        }
        "delete" => {
            ssh::delete_remote(state, string(body, "id").as_str(), string(body, "path").as_str())?;
            Ok(json!({ "ok": true }))
        }
        "upload" => {
            let bytes = ssh::upload(
                state,
                string(body, "id").as_str(),
                string(body, "localPath").as_str(),
                string(body, "remotePath").as_str(),
            )?;
            Ok(json!(bytes))
        }
        "download" => {
            let bytes = ssh::download(
                state,
                string(body, "id").as_str(),
                string(body, "remotePath").as_str(),
                string(body, "localPath").as_str(),
            )?;
            Ok(json!(bytes))
        }
        _ => Err("本地服务版本较旧，不支持这个操作。请更新并重启本地服务后重试。".into()),
    }
}

fn parse_input<T: DeserializeOwned>(body: &Value) -> Result<T, String> {
    let value = body.get("input").cloned().unwrap_or_else(|| body.clone());
    serde_json::from_value(value).map_err(|error| format!("请求参数不正确：{error}"))
}

fn string(body: &Value, key: &str) -> String {
    body.get(key)
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string()
}

/* ------------------------------------------------------------------ */
/* HTTP helpers                                                        */
/* ------------------------------------------------------------------ */

fn header(request: &Request, name: &str) -> Option<String> {
    request
        .headers()
        .iter()
        .find(|header| header.field.to_string().eq_ignore_ascii_case(name))
        .map(|header| header.value.as_str().to_string())
}

fn origin_allowed(origin: Option<&str>) -> bool {
    let Some(origin) = origin else { return true };
    if origin == "null" || origin == APP_ORIGIN {
        return true;
    }
    if let Ok(extra) = std::env::var("DEBUGINSSH_ORIGINS") {
        if extra.split(',').map(str::trim).any(|value| value == origin) {
            return true;
        }
    }
    let lower = origin.to_ascii_lowercase();
    for prefix in ["http://127.0.0.1", "http://localhost", "http://[::1]"] {
        if let Some(rest) = lower.strip_prefix(prefix) {
            if rest.is_empty() {
                return true;
            }
            if rest.starts_with(':') && rest[1..].chars().all(|c| c.is_ascii_digit()) {
                return true;
            }
        }
    }
    false
}

fn host_allowed(host: Option<&str>) -> bool {
    let Some(host) = host else { return false };
    let name = host.split(':').next().unwrap_or("").trim_matches(|c| c == '[' || c == ']');
    matches!(name, "127.0.0.1" | "localhost" | "::1")
}

fn cors<T: Read>(response: &mut Response<T>, origin: Option<&str>, allowed: bool) {
    if allowed {
        if let Some(origin) = origin {
            response.add_header(make_header("Access-Control-Allow-Origin", origin));
            response.add_header(make_header("Vary", "Origin"));
        } else {
            response.add_header(make_header("Access-Control-Allow-Origin", "*"));
        }
        response.add_header(make_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS"));
        response.add_header(make_header("Access-Control-Allow-Headers", "content-type"));
        response.add_header(make_header("Access-Control-Allow-Private-Network", "true"));
    }
    response.add_header(make_header("X-Content-Type-Options", "nosniff"));
}

fn send_json(request: Request, status: u16, value: &Value, origin: Option<&str>, allowed: bool) {
    let body = serde_json::to_vec(value).unwrap_or_else(|_| b"{}".to_vec());
    let mut response = Response::from_data(body).with_status_code(status);
    response.add_header(make_header("Content-Type", "application/json; charset=utf-8"));
    response.add_header(make_header("Cache-Control", "no-store"));
    cors(&mut response, origin, allowed);
    let _ = request.respond(response);
}

fn make_header(name: &str, value: &str) -> Header {
    Header::from_bytes(name.as_bytes(), value.as_bytes()).expect("valid header")
}

fn mime_for(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or("").to_ascii_lowercase().as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "webmanifest" => "application/manifest+json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "map" => "application/json; charset=utf-8",
        "txt" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn serve_static(request: Request, path: &str, origin: Option<&str>, allowed: bool, _port: u16) {
    let decoded = percent_decode_str(path).decode_utf8_lossy();
    let mut rel = decoded.trim_start_matches('/').to_string();
    if rel.is_empty() || !rel.contains('.') {
        rel = "index.html".into();
    }
    if rel.split('/').any(|part| part == "..") || rel.contains('\\') {
        let body = b"forbidden".to_vec();
        let mut response = Response::from_data(body).with_status_code(403);
        cors(&mut response, origin, allowed);
        let _ = request.respond(response);
        return;
    }
    let file = DIST
        .get_file(Path::new(&rel))
        .or_else(|| DIST.get_file("index.html"));
    let Some(file) = file else {
        let mut response = Response::from_string("还没有构建网页。").with_status_code(500);
        cors(&mut response, origin, allowed);
        let _ = request.respond(response);
        return;
    };
    let is_html = rel.ends_with(".html");
    let mime = if is_html { "text/html; charset=utf-8" } else { mime_for(&rel) };
    let mut response = Response::from_data(file.contents().to_vec()).with_status_code(200);
    response.add_header(make_header("Content-Type", mime));
    response.add_header(make_header(
        "Cache-Control",
        if is_html { "no-cache" } else { "public, max-age=3600" },
    ));
    cors(&mut response, origin, allowed);
    let _ = request.respond(response);
}

/* ------------------------------------------------------------------ */
/* health, browser, per-user install and autostart                     */
/* ------------------------------------------------------------------ */

fn bridge_alive(port: u16) -> bool {
    let address = format!("127.0.0.1:{port}");
    let Ok(mut addresses) = address.to_socket_addrs() else {
        return false;
    };
    let Some(target) = addresses.next() else {
        return false;
    };
    let Ok(mut stream) = TcpStream::connect_timeout(&target, Duration::from_millis(700)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(900)));
    let _ = stream.write_all(b"GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n");
    let mut response = String::new();
    let _ = stream.read_to_string(&mut response);
    response.starts_with("HTTP/1.1 200") && response.contains("\"ssh\":true")
}

fn open_browser(url: &str) {
    let _ = (|| -> std::io::Result<()> {
        #[cfg(target_os = "windows")]
        {
            Command::new("cmd")
                .args(["/C", "start", "", url])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .hide_console().spawn()?;
        }
        #[cfg(target_os = "macos")]
        {
            Command::new("open").arg(url).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).hide_console().spawn()?;
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            Command::new("xdg-open").arg(url).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).hide_console().spawn()?;
        }
        Ok(())
    })();
}

fn base_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Some(value) = std::env::var_os("LOCALAPPDATA").or_else(|| std::env::var_os("APPDATA")) {
            return PathBuf::from(value).join("DebugInSSH");
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home).join("Library/Application Support/DebugInSSH");
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(value) = std::env::var_os("XDG_DATA_HOME") {
            return PathBuf::from(value).join("debuginssh");
        }
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home).join(".local/share/debuginssh");
        }
    }
    std::env::temp_dir().join("debuginssh")
}

fn install_path() -> PathBuf {
    base_dir().join(if cfg!(windows) { "debuginssh-bridge.exe" } else { "debuginssh-bridge" })
}

fn ensure_installed() -> Result<(), String> {
    let current = std::env::current_exe().map_err(|error| format!("无法定位程序：{error}"))?;
    let target = install_path();
    if current == target {
        return Ok(());
    }
    let parent = target.parent().ok_or("无法确定安装目录")?;
    std::fs::create_dir_all(parent).map_err(|error| format!("无法创建安装目录：{error}"))?;
    // A running copy cannot be replaced on Windows; ignore that and keep the
    // current process serving.
    if std::fs::copy(&current, &target).is_err() {
        return Ok(());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&target, std::fs::Permissions::from_mode(0o755));
    }
    log(&format!("installed to {}", target.display()));
    Ok(())
}

fn autostart_file() -> PathBuf {
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(value) = std::env::var_os("XDG_CONFIG_HOME") {
            return PathBuf::from(value).join("autostart/debuginssh.desktop");
        }
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home).join(".config/autostart/debuginssh.desktop");
        }
    }
    base_dir().join("autostart.desktop")
}

fn protocol_file() -> PathBuf {
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(value) = std::env::var_os("XDG_DATA_HOME") {
            return PathBuf::from(value).join("applications/debuginssh-handler.desktop");
        }
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home).join(".local/share/applications/debuginssh-handler.desktop");
        }
    }
    base_dir().join("protocol.desktop")
}

fn register_all() -> Result<(), String> {
    let installed = install_path();
    let exe = installed.to_string_lossy().replace('"', "\\\"");
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let autostart = format!(
            "[Desktop Entry]\nType=Application\nName=DebugInSSH 本地服务\nComment=网页版连接真实 SSH 服务器\nExec=\"{exe}\" --serve --no-open\nTerminal=false\nNoDisplay=true\nX-GNOME-Autostart-enabled=true\n"
        );
        let path = autostart_file();
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        std::fs::write(&path, autostart).map_err(|error| format!("无法写入开机启动：{error}"))?;

        let protocol = format!(
            "[Desktop Entry]\nType=Application\nName=DebugInSSH\nComment=启动 DebugInSSH 本地服务\nExec=\"{exe}\" --launch %u\nTerminal=false\nNoDisplay=true\nMimeType=x-scheme-handler/debuginssh;\n"
        );
        let handler = protocol_file();
        if let Some(parent) = handler.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        std::fs::write(&handler, protocol).map_err(|error| format!("无法写入网页唤起：{error}"))?;
        let _ = Command::new("xdg-mime")
            .args(["default", "debuginssh-handler.desktop", "x-scheme-handler/debuginssh"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .hide_console().status();
        let _ = Command::new("update-desktop-database")
            .arg(protocol_file().parent().unwrap_or(Path::new(".")))
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .hide_console().status();
    }
    #[cfg(target_os = "windows")]
    {
        let _ = Command::new("reg")
            .args([
                "add",
                "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
                "/v",
                "DebugInSSH",
                "/t",
                "REG_SZ",
                "/d",
                &format!("\"{}\" --serve --no-open", installed.display()),
                "/f",
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .hide_console().status();
        let _ = Command::new("reg")
            .args(["add", "HKCU\\Software\\Classes\\debuginssh", "/ve", "/t", "REG_SZ", "/d", "URL:DebugInSSH Protocol", "/f"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .hide_console().status();
        let _ = Command::new("reg")
            .args(["add", "HKCU\\Software\\Classes\\debuginssh", "/v", "URL Protocol", "/t", "REG_SZ", "/d", "", "/f"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .hide_console().status();
        let _ = Command::new("reg")
            .args([
                "add",
                "HKCU\\Software\\Classes\\debuginssh\\shell\\open\\command",
                "/ve",
                "/t",
                "REG_SZ",
                "/d",
                &format!("\"{}\" --launch \"%1\"", installed.display()),
                "/f",
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .hide_console().status();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = (exe, installed);
    }
    Ok(())
}

fn uninstall_local() {
    let _ = std::fs::remove_file(autostart_file());
    let _ = std::fs::remove_file(protocol_file());
    #[cfg(target_os = "windows")]
    {
        let _ = Command::new("reg")
            .args(["delete", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "DebugInSSH", "/f"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .hide_console().status();
        let _ = Command::new("reg")
            .args(["delete", "HKCU\\Software\\Classes\\debuginssh", "/f"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .hide_console().status();
    }
    log("uninstalled autostart and protocol handler");
}

fn stop_running(port: u16) {
    if !bridge_alive(port) {
        return;
    }
    if let Ok(mut stream) = TcpStream::connect(("127.0.0.1", port)) {
        let request = format!(
            "POST /api/shutdown HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 2\r\nConnection: close\r\nContent-Type: application/json\r\n\r\n{{}}"
        );
        let _ = stream.write_all(request.as_bytes());
        thread::sleep(Duration::from_millis(350));
    }
}

fn log(message: &str) {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_secs())
        .unwrap_or(0);
    let line = format!("[{stamp}] {message}\n");
    let _ = std::fs::create_dir_all(base_dir());
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(base_dir().join("local-service.log"))
    {
        let _ = file.write_all(line.as_bytes());
    }
}
