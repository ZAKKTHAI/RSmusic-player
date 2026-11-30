use serde::Serialize;
use std::process::Command;

#[derive(Serialize)]
pub struct PlaylistInfo {
    pub title: Option<String>,
    pub uploader: Option<String>,
    pub entries: Vec<PlaylistEntry>,
}

#[derive(Serialize)]
pub struct PlaylistEntry {
    pub id: Option<String>,
    pub title: Option<String>,
}

#[tauri::command]
pub fn get_youtube_playlist(url: String) -> Result<PlaylistInfo, String> {
    // YouTubeのURLからlist=を取得
    let list_id = url
        .split('?')
        .nth(1)
        .and_then(|query| {
            query
                .split('&')
                .find_map(|param| param.strip_prefix("list="))
        })
        .ok_or("URLにlist=がありません")?;

    if list_id.is_empty()
        || !list_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err("プレイリストIDが不正です".into());
    }

    let playlist_url =
        format!("https://www.youtube.com/playlist?list={}", list_id);

    let output = Command::new("yt-dlp")
        .args([
            "--flat-playlist",
            "--dump-single-json",
            "--no-warnings",
            "--no-progress",
            &playlist_url,
        ])
        .output()
        .map_err(|e| format!("yt-dlpの実行に失敗: {}", e))?;

    if !output.status.success() {
        return Err(format!(
            "yt-dlpエラー: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }

    let data: serde_json::Value =
        serde_json::from_slice(&output.stdout)
            .map_err(|e| format!("JSON解析エラー: {}", e))?;

    let entries = data["entries"]
        .as_array()
        .ok_or("プレイリストの動画一覧を取得できませんでした")?
        .iter()
        .map(|entry| PlaylistEntry {
            id: entry["id"].as_str().map(String::from),
            title: entry["title"].as_str().map(String::from),
        })
        .collect();

    Ok(PlaylistInfo {
        title: data["title"].as_str().map(String::from),
        uploader: data["uploader"].as_str().map(String::from),
        entries,
    })
}
