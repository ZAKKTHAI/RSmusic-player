use serde::{Deserialize, Serialize};
use std::fs;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Track {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub url: String,
    pub thumbnail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueData {
    pub tracks: Vec<Track>,
    pub current_index: i32,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum StoredQueue {
    Current(QueueData),
    Legacy(Vec<Track>),
}

fn queue_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("queue.json"))
}

fn read_queue(app: &AppHandle) -> Result<QueueData, String> {
    let path = queue_path(app)?;

    if !path.exists() {
        return Ok(QueueData {
            tracks: Vec::new(),
            current_index: -1,
        });
    }

    let content = fs::read_to_string(path).map_err(|e| e.to_string())?;

    match serde_json::from_str::<StoredQueue>(&content).map_err(|e| e.to_string())? {
        StoredQueue::Current(data) => Ok(data),
        StoredQueue::Legacy(tracks) => Ok(QueueData {
            tracks,
            current_index: 0,
        }),
    }
}

fn write_queue(app: &AppHandle, data: &QueueData) -> Result<(), String> {
    let path = queue_path(app)?;
    let json = serde_json::to_string_pretty(data).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_queue_batch(app: AppHandle, tracks: Vec<Track>) -> Result<usize, String> {
    let mut queue = read_queue(&app)?;
    let count = tracks.len();

    if queue.tracks.is_empty() && count > 0 {
        queue.current_index = 0;
    }

    queue.tracks.extend(tracks);
    write_queue(&app, &queue)?;

    Ok(count)
}

#[tauri::command]
pub fn load_queue(app: AppHandle) -> Result<QueueData, String> {
    read_queue(&app)
}

#[tauri::command]
pub fn replace_queue(app: AppHandle, tracks: Vec<Track>, current_index: i32) -> Result<(), String> {
    let data = QueueData {
        tracks,
        current_index,
    };

    write_queue(&app, &data)
}
