use portable_pty::{CommandBuilder, PtySize, native_pty_system};
use std::{
    io::{Read, Write},
    sync::Mutex,
    thread,
};
use tauri::{AppHandle, Emitter, State};

struct TerminalSession {
    writer: Box<dyn Write + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
    master: Box<dyn portable_pty::MasterPty + Send>,
}

#[derive(Default)]
pub struct TerminalState {
    session: Mutex<Option<TerminalSession>>,
}

#[tauri::command]
pub fn terminal_connect(
    app: AppHandle,
    state: State<'_, TerminalState>,
    host: String,
    username: String,
    port: u16,
) -> Result<(), String> {
    let host = host.trim().to_string();
    let username = username.trim().to_string();

    if host.is_empty() || username.is_empty() {
        return Err("ホスト名とユーザー名を入力してください".into());
    }

    if host.starts_with('-')
        || host.chars().any(char::is_whitespace)
        || username.starts_with('-')
        || username.chars().any(char::is_whitespace)
    {
        return Err("ホスト名またはユーザー名が不正です".into());
    }

    let mut session = state.session.lock().map_err(|e| e.to_string())?;

    if session.is_some() {
        return Err("既にSSHセッションが存在します".into());
    }

    let pty_system = native_pty_system();
    let pair = pty_system
        .openpty(PtySize {
            rows: 30,
            cols: 100,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("PTY作成失敗: {e}"))?;

    let mut cmd = CommandBuilder::new("ssh");
    cmd.arg("-tt");
    cmd.arg("-p");
    cmd.arg(port.to_string());
    cmd.arg("-o");
    cmd.arg("ConnectTimeout=8");
    cmd.arg("-l");
    cmd.arg(username);
    cmd.arg(host);

    let child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("SSH起動失敗: {e}"))?;

    drop(pair.slave);

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("PTY読み込み失敗: {e}"))?;

    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("PTY書き込み失敗: {e}"))?;

    let app_handle = app.clone();

    thread::spawn(move || {
        let mut buffer = [0u8; 4096];

        loop {
            match reader.read(&mut buffer) {
                Ok(0) => break,
                Ok(size) => {
                    let output = String::from_utf8_lossy(&buffer[..size]).to_string();
                    let _ = app_handle.emit("terminal-output", output);
                }
                Err(_) => break,
            }
        }

        let _ = app_handle.emit("terminal-closed", ());
    });

    *session = Some(TerminalSession {
        writer,
        child,
        master: pair.master,
    });

    Ok(())
}

#[tauri::command]
pub fn terminal_write(state: State<'_, TerminalState>, data: String) -> Result<(), String> {
    let mut session = state.session.lock().map_err(|e| e.to_string())?;
    let session = session
        .as_mut()
        .ok_or_else(|| "SSHセッションがありません".to_string())?;

    session
        .writer
        .write_all(data.as_bytes())
        .map_err(|e| format!("入力送信失敗: {e}"))?;

    session.writer.flush().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn terminal_resize(
    state: State<'_, TerminalState>,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let session = state.session.lock().map_err(|e| e.to_string())?;
    let session = session
        .as_ref()
        .ok_or_else(|| "SSHセッションがありません".to_string())?;

    session
        .master
        .resize(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("端末サイズ変更失敗: {e}"))
}

#[tauri::command]
pub fn terminal_disconnect(state: State<'_, TerminalState>) -> Result<(), String> {
    let mut session = state.session.lock().map_err(|e| e.to_string())?;

    if let Some(mut session) = session.take() {
        let _ = session.child.kill();
    }

    Ok(())
}
