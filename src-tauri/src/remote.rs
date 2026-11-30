use std::process::Command;

#[tauri::command]
pub async fn ssh_test(
    host: String,
    username: String,
    port: u16,
    password: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let host = host.trim();
        let username = username.trim();

        if host.is_empty() || username.is_empty() {
            return Err("ホスト名とユーザー名を入力してください".to_string());
        }

        if host.starts_with('-')
            || host.chars().any(char::is_whitespace)
            || username.starts_with('-')
            || username.chars().any(char::is_whitespace)
        {
            return Err("ホスト名またはユーザー名が不正です".to_string());
        }

        let mut command = if password.is_empty() {
            let mut cmd = Command::new("ssh");
            cmd.arg("-o").arg("BatchMode=yes");
            cmd
        } else {
            let mut cmd = Command::new("sshpass");
            cmd.arg("-e")
                .env("SSHPASS", &password)
                .arg("ssh")
                .arg("-o")
                .arg("BatchMode=no")
                .arg("-o")
                .arg("PreferredAuthentications=publickey,password");
            cmd
        };

        let output = command
            .arg("-o")
            .arg("ConnectTimeout=8")
            .arg("-o")
            .arg("StrictHostKeyChecking=ask")
            .arg("-p")
            .arg(port.to_string())
            .arg("-l")
            .arg(username)
            .arg(host)
            .arg("printf 'RSmusic SSH connection OK'")
            .output()
            .map_err(|e| format!("SSHを実行できません: {e}"))?;

        if output.status.success() {
            Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
        } else {
            let error = String::from_utf8_lossy(&output.stderr).trim().to_string();
            Err(if error.is_empty() {
                format!("SSH接続失敗: {}", output.status)
            } else {
                error
            })
        }
    })
    .await
    .map_err(|e| format!("SSH処理エラー: {e}"))?
}

#[tauri::command]
pub async fn ssh_info(
    host: String,
    username: String,
    port: u16,
    password: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let host = host.trim();
        let username = username.trim();

        if host.is_empty() || username.is_empty() {
            return Err("ホスト名とユーザー名を入力してください".to_string());
        }

        if host.starts_with('-')
            || host.chars().any(char::is_whitespace)
            || username.starts_with('-')
            || username.chars().any(char::is_whitespace)
        {
            return Err("ホスト名またはユーザー名が不正です".to_string());
        }

        let mut command = if password.is_empty() {
            let mut cmd = Command::new("ssh");
            cmd.arg("-o").arg("BatchMode=yes");
            cmd
        } else {
            let mut cmd = Command::new("sshpass");
            cmd.arg("-e")
                .env("SSHPASS", &password)
                .arg("ssh")
                .arg("-o")
                .arg("BatchMode=no")
                .arg("-o")
                .arg("PreferredAuthentications=publickey,password");
            cmd
        };

        let remote_command = "printf '%s\\n' '=== OS ==='; cat /etc/os-release 2>/dev/null | grep -E '^(NAME|PRETTY_NAME)='; printf '%s\\n' '=== Kernel ==='; uname -r; printf '%s\\n' '=== Memory ==='; free -h; printf '%s\\n' '=== mpv ==='; command -v mpv || true; printf '%s\\n' '=== yt-dlp ==='; command -v yt-dlp || true; printf '%s\\n' '=== Bluetooth ==='; command -v bluetoothctl || true";

        let output = command
            .arg("-o").arg("ConnectTimeout=8")
            .arg("-o").arg("StrictHostKeyChecking=ask")
            .arg("-p").arg(port.to_string())
            .arg("-l").arg(username)
            .arg(host)
            .arg(remote_command)
            .output()
            .map_err(|e| format!("SSHを実行できません: {e}"))?;

        if output.status.success() {
            Ok(String::from_utf8_lossy(&output.stdout).to_string())
        } else {
            Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
        }
    })
    .await
    .map_err(|e| format!("SSH処理エラー: {e}"))?
}
