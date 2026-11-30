mod player;
mod remote;
mod terminal;
use tauri::Manager;
mod playlist;
use player::{MpvState, mpv_get_status, mpv_pause, mpv_play, mpv_resume, mpv_start, mpv_stop};
mod queue;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(MpvState::default())
        .manage(terminal::TerminalState::default())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            remote::ssh_test,
            remote::ssh_info,
            mpv_start,
            mpv_play,
            mpv_pause,
            mpv_resume,
            mpv_stop,
            mpv_get_status,
            terminal::terminal_connect,
            terminal::terminal_write,
            terminal::terminal_resize,
            terminal::terminal_disconnect,
            playlist::get_youtube_playlist,
            queue::save_queue_batch,
            queue::load_queue,
            queue::replace_queue,
        ])
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::CloseRequested { .. }) {
                window.state::<MpvState>().shutdown();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
