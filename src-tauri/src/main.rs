#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ssh;

use serde::Serialize;
use tauri::State;

#[derive(Serialize)]
struct SimpleResult {
    ok: bool,
}

#[derive(Serialize)]
struct SessionState {
    connected: bool,
    shell: bool,
}

#[tauri::command(async)]
fn ssh_connect(
    state: State<'_, ssh::AppState>,
    input: ssh::ConnectInput,
) -> Result<ssh::ConnectInfo, String> {
    let (session, info) = ssh::connect(&input)?;
    let mut sessions = state.sessions.lock().map_err(|_| "会话列表已损坏")?;
    sessions.insert(input.id.clone(), session);
    drop(sessions);
    ssh::remember_input(&state, &input);
    Ok(info)
}

#[tauri::command(async)]
fn ssh_test(input: ssh::ConnectInput) -> Result<ssh::ConnectInfo, String> {
    let (_session, info) = ssh::connect(&input)?;
    Ok(info)
}

#[tauri::command(async)]
fn ssh_exec(
    state: State<'_, ssh::AppState>,
    id: String,
    command: String,
) -> Result<ssh::ExecResult, String> {
    ssh::exec(&state, &id, &command)
}

#[tauri::command(async)]
fn ssh_shell_open(
    state: State<'_, ssh::AppState>,
    id: String,
    cols: u32,
    rows: u32,
) -> Result<ssh::ShellOpen, String> {
    ssh::open_shell(&state, &id, cols, rows)
}

#[tauri::command(async)]
fn ssh_shell_read(
    state: State<'_, ssh::AppState>,
    id: String,
    seq: u64,
    rev: u64,
    timeout: u64,
) -> Result<ssh::ShellRead, String> {
    ssh::read_shell(&state, &id, seq, rev, timeout)
}

#[tauri::command(async)]
fn ssh_shell_write(state: State<'_, ssh::AppState>, id: String, data: String) -> Result<SimpleResult, String> {
    ssh::write_shell(&state, &id, &data)?;
    Ok(SimpleResult { ok: true })
}

#[tauri::command(async)]
fn ssh_shell_resize(
    state: State<'_, ssh::AppState>,
    id: String,
    cols: u32,
    rows: u32,
) -> SimpleResult {
    let _ = ssh::resize_shell(&state, &id, cols, rows);
    SimpleResult { ok: true }
}

#[tauri::command(async)]
fn ssh_shell_close(state: State<'_, ssh::AppState>, id: String) -> SimpleResult {
    ssh::close_shell(&state, &id);
    SimpleResult { ok: true }
}

#[tauri::command(async)]
fn ssh_disconnect(state: State<'_, ssh::AppState>, id: String) -> SimpleResult {
    ssh::disconnect(&state, &id);
    SimpleResult { ok: true }
}

#[tauri::command(async)]
fn ai_analyze(
    text: String,
    command: String,
    timeout_seconds: Option<u64>,
) -> Result<ssh::AiAnalyzeResult, String> {
    ssh::analyze_with_dsh(&text, &command, timeout_seconds.unwrap_or(180))
}

#[tauri::command(async)]
fn ssh_list(
    state: State<'_, ssh::AppState>,
    id: String,
    path: String,
) -> Result<ssh::DirListing, String> {
    ssh::list_remote(&state, &id, &path)
}

#[tauri::command(async)]
fn local_list(path: Option<String>) -> Result<ssh::DirListing, String> {
    ssh::list_local(path.as_deref().unwrap_or("~"))
}

#[tauri::command(async)]
fn local_home() -> String {
    ssh::local_home()
}

#[tauri::command(async)]
fn local_exec(command: String) -> Result<ssh::ExecResult, String> {
    ssh::exec_local(&command)
}

#[tauri::command(async)]
fn sftp_upload(
    state: State<'_, ssh::AppState>,
    id: String,
    local_path: String,
    remote_path: String,
) -> Result<u64, String> {
    ssh::upload(&state, &id, &local_path, &remote_path)
}

#[tauri::command(async)]
fn sftp_download(
    state: State<'_, ssh::AppState>,
    id: String,
    remote_path: String,
    local_path: String,
) -> Result<u64, String> {
    ssh::download(&state, &id, &remote_path, &local_path)
}

#[tauri::command(async)]
fn mkdir_local(path: String) -> Result<SimpleResult, String> {
    ssh::mkdir_local(&path)?;
    Ok(SimpleResult { ok: true })
}

#[tauri::command(async)]
fn mkdir_remote(state: State<'_, ssh::AppState>, id: String, path: String) -> Result<SimpleResult, String> {
    ssh::mkdir_remote(&state, &id, &path)?;
    Ok(SimpleResult { ok: true })
}

#[tauri::command(async)]
fn delete_local(path: String) -> Result<SimpleResult, String> {
    ssh::delete_local(&path)?;
    Ok(SimpleResult { ok: true })
}

#[tauri::command(async)]
fn delete_remote(state: State<'_, ssh::AppState>, id: String, path: String) -> Result<SimpleResult, String> {
    ssh::delete_remote(&state, &id, &path)?;
    Ok(SimpleResult { ok: true })
}

#[tauri::command(async)]
fn ssh_session_state(state: State<'_, ssh::AppState>, id: String) -> Result<SessionState, String> {
    let connected = ssh::session_state(&state, &id)?;
    let shell = state
        .shells
        .lock()
        .map(|values| values.contains_key(&id))
        .unwrap_or(false);
    Ok(SessionState { connected, shell })
}

#[tauri::command(async)]
fn local_shell_open(
    state: State<'_, ssh::AppState>,
    id: String,
    cols: u32,
    rows: u32,
) -> Result<ssh::ShellOpen, String> {
    ssh::open_local_shell(&state, &id, cols, rows)
}

#[tauri::command(async)]
fn local_shell_read(
    state: State<'_, ssh::AppState>,
    id: String,
    seq: u64,
    rev: u64,
    timeout: u64,
) -> Result<ssh::ShellRead, String> {
    ssh::read_local_shell(&state, &id, seq, rev, timeout)
}

#[tauri::command(async)]
fn local_shell_write(state: State<'_, ssh::AppState>, id: String, data: String) -> Result<SimpleResult, String> {
    ssh::write_local_shell(&state, &id, &data)?;
    Ok(SimpleResult { ok: true })
}

#[tauri::command(async)]
fn local_shell_resize(
    state: State<'_, ssh::AppState>,
    id: String,
    cols: u32,
    rows: u32,
) -> SimpleResult {
    let _ = ssh::resize_local_shell(&state, &id, cols, rows);
    SimpleResult { ok: true }
}

#[tauri::command(async)]
fn local_shell_close(state: State<'_, ssh::AppState>, id: String) -> SimpleResult {
    ssh::close_local_shell(&state, &id);
    SimpleResult { ok: true }
}

#[tauri::command(async)]
fn telnet_open(
    state: State<'_, ssh::AppState>,
    id: String,
    host: String,
    port: u16,
    cols: u32,
    rows: u32,
) -> Result<SimpleResult, String> {
    ssh::open_telnet(&state, &id, &host, port, cols, rows)?;
    Ok(SimpleResult { ok: true })
}

#[tauri::command(async)]
fn telnet_read(
    state: State<'_, ssh::AppState>,
    id: String,
    seq: u64,
    rev: u64,
    timeout: u64,
) -> Result<ssh::ShellRead, String> {
    ssh::read_telnet(&state, &id, seq, rev, timeout)
}

#[tauri::command(async)]
fn telnet_write(state: State<'_, ssh::AppState>, id: String, data: String) -> Result<SimpleResult, String> {
    ssh::write_telnet(&state, &id, &data)?;
    Ok(SimpleResult { ok: true })
}

#[tauri::command(async)]
fn telnet_resize(
    state: State<'_, ssh::AppState>,
    id: String,
    cols: u32,
    rows: u32,
) -> SimpleResult {
    let _ = ssh::resize_telnet(&state, &id, cols, rows);
    SimpleResult { ok: true }
}

#[tauri::command(async)]
fn telnet_close(state: State<'_, ssh::AppState>, id: String) -> SimpleResult {
    ssh::close_telnet(&state, &id);
    SimpleResult { ok: true }
}

#[tauri::command(async)]
fn telnet_state(state: State<'_, ssh::AppState>, id: String) -> Result<SessionState, String> {
    let connected = ssh::telnet_state(&state, &id)?;
    Ok(SessionState { connected, shell: true })
}


#[tauri::command]
fn window_start_drag(window: tauri::WebviewWindow) -> Result<(), String> {
    window.start_dragging().map_err(|error| error.to_string())
}

#[tauri::command]
fn window_minimize(window: tauri::WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|error| error.to_string())
}

#[tauri::command]
fn window_toggle_maximize(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.is_maximized().unwrap_or(false) {
        window.unmaximize().map_err(|error| error.to_string())?;
    } else {
        window.maximize().map_err(|error| error.to_string())?;
    }
    /* #52: on Windows the WebView2 client area can keep the pre-toggle size
       until the window receives focus again (clicking the taskbar used to
       fix it). Re-focus once the animation has settled so the webview gets
       the new client size and the custom title bar repaints. */
    let focused = window.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(120));
        let _ = focused.set_focus();
    });
    Ok(())
}

#[tauri::command]
fn window_close(window: tauri::WebviewWindow) -> Result<(), String> {
    window.close().map_err(|error| error.to_string())
}

/// Open an http(s) URL in the person's normal browser (#44). Tauri's webview
/// does not follow target="_blank" links on every platform, so the GitHub link
/// asks the Rust side explicitly.
#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("只允许打开 http(s) 链接".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("cmd")
            .arg("/C")
            .arg("start")
            .arg("")
            .arg(&url)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .creation_flags(0x0800_0000)
            .spawn()
            .map_err(|error| format!("无法打开浏览器：{error}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&url)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|error| format!("无法打开浏览器：{error}"))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&url)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|error| format!("无法打开浏览器：{error}"))?;
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .manage(ssh::AppState::default())
        .invoke_handler(tauri::generate_handler![
            ssh_connect,
            ssh_test,
            ssh_exec,
            ssh_shell_open,
            ssh_shell_read,
            ssh_shell_write,
            ssh_shell_resize,
            ssh_shell_close,
            ssh_session_state,
            ssh_disconnect,
            local_shell_open,
            local_shell_read,
            local_shell_write,
            local_shell_resize,
            local_shell_close,
            telnet_open,
            telnet_read,
            telnet_write,
            telnet_resize,
            telnet_close,
            telnet_state,
            ssh_list,
            local_list,
            local_home,
            local_exec,
            sftp_upload,
            sftp_download,
            mkdir_local,
            mkdir_remote,
            delete_local,
            delete_remote,
            ai_analyze,
            window_start_drag,
            window_minimize,
            window_toggle_maximize,
            window_close,
            open_external
        ])
        .run(tauri::generate_context!())
        .expect("error while running DebugInSSH");
}
