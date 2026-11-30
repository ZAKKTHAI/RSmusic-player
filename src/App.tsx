import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Track } from "./types/music";
import { useQueue } from "./hooks/useQueue";
import { getYouTubeThumbnail } from "./utils/thumbnail";
import "./App.css";
import { listen } from "@tauri-apps/api/event";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";

type MpvStatus = {
  playing: boolean;
  paused: boolean;
  title: string | null;
  position: number | null;
  duration: number | null;
  volume: number | null;
  eof_reached: boolean;
};

type YouTubePlaylist = {
  title: string | null;
  uploader: string | null;
  entries: {
    id: string | null;
    title: string | null;
  }[];
};

type Page = "home" | "search" | "library" | "playlists" | "queue" | "ssh";

function formatTime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return "0:00";

  const min = Math.floor(seconds / 60);
  const sec = Math.floor(seconds % 60);

  return `${min}:${String(sec).padStart(2, "0")}`;
}

function App() {
  const [page, setPage] = useState<Page>("home");
  type PlaybackTarget = "local" | "remote";
  const [url, setUrl] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<MpvStatus | null>(null);
  const [message, setMessage] = useState("プレーヤーを準備しています...");
  const [loading, setLoading] = useState(false);

  const [sshHost, setSshHost] = useState("");
  const [sshUsername, setSshUsername] = useState("zakkth");
  const [sshPort, setSshPort] = useState("22");
  const [sshConnected, setSshConnected] = useState(false);
  const [sshMessage, setSshMessage] = useState("");
  const [sshLoading, setSshLoading] = useState(false);
  const [sshPassword, setSshPassword] = useState("");
  const [remoteInfo, setRemoteInfo] = useState("");
  const [remoteInfoLoading, setRemoteInfoLoading] = useState(false);

  const terminalContainerRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const [terminalConnected, setTerminalConnected] = useState(false);
  const [terminalMessage, setTerminalMessage] = useState("");
  const [playbackTarget, setPlaybackTarget] =
    useState<PlaybackTarget>("local");

  const [playlistUrl, setPlaylistUrl] = useState("");
  const [playlistInfo, setPlaylistInfo] =
    useState<YouTubePlaylist | null>(null);
  const [playlistLoading, setPlaylistLoading] = useState(false);
  const [playlistError, setPlaylistError] = useState("");

  const [remoteStatus, setRemoteStatus] = useState<MpvStatus | null>(null);
  const remoteStatusBufferRef = useRef("");



  async function testSshConnection() {
    if (!sshHost.trim() || !sshUsername.trim()) {
      setSshMessage("ホスト名とユーザー名を入力してください");
      return;
    }

    const port = Number(sshPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setSshMessage("ポート番号が不正です");
      return;
    }

    setSshLoading(true);
    setSshConnected(false);
    setSshMessage("SSH接続を確認しています...");

    try {
      const result = await invoke<string>("ssh_test", {
        host: sshHost.trim(),
        username: sshUsername.trim(),
        port,
        password: sshPassword,
      });


      setSshConnected(true);
      setSshMessage(result);
    } catch (error) {
      setSshConnected(false);
      setSshMessage(String(error));
    } finally {
      setSshLoading(false);
      setSshPassword("");
    }
  }

  async function fetchRemoteInfo() {
    if (!sshHost.trim() || !sshUsername.trim()) {
      setRemoteInfo("ホスト名とユーザー名を入力してください");
      return;
    }

    const port = Number(sshPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setRemoteInfo("ポート番号が不正です");
      return;
    }

    setRemoteInfoLoading(true);
    setRemoteInfo("リモート環境を調査しています...");

    try {
      const result = await invoke<string>("ssh_info", {
        host: sshHost.trim(),
        username: sshUsername.trim(),
        port,
        password: sshPassword,
      });

      setRemoteInfo(result);
    } catch (error) {
      setRemoteInfo(`取得失敗: ${String(error)}`);
    } finally {
      setRemoteInfoLoading(false);
    }
  }

  async function connectTerminal() {
    const host = sshHost.trim();
    const username = sshUsername.trim();

    if (!host || !username) {
      setTerminalMessage("ホスト名とユーザー名を入力してください");
      return;
    }

    const port = Number(sshPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setTerminalMessage("ポート番号が不正です");
      return;
    }

    try {
      setTerminalMessage("SSHセッションを開始しています...");
      await invoke("terminal_connect", {
        host,
        username,
        port,
      });
      setTerminalConnected(true);
      setTerminalMessage("SSHプロセスを起動しました。認証を進めてください。");
      terminalRef.current?.focus();
    } catch (error) {
      setTerminalConnected(false);
      setTerminalMessage(`接続失敗: ${String(error)}`);
    }
  }

  async function disconnectTerminal() {
    try {
      await invoke("terminal_disconnect");
      setTerminalMessage("切断しました");
    } catch (error) {
      setTerminalMessage(`切断エラー: ${String(error)}`);
    } finally {
      setTerminalConnected(false);
    }
  }



  const [isArtworkRotating, setIsArtworkRotating] = useState(false);
  const [rotationSpeed, setRotationSpeed] = useState<"normal" | "fast">("normal");
  const [lastPlayedUrl, setLastPlayedUrl] = useState<string | null>(null);
  const eofHandledRef = useRef(false);


  const {
    queue,
    currentIndex,
    currentTrack,
    repeatMode,
    addTrack,
    nextTrack,
    previousTrack,
    cycleRepeatMode,
    addTracks,
    clearQueue,
  } = useQueue();

  console.log({
    queue,
    currentIndex,
    currentTrack,
    repeatMode,
    addTrack,
    nextTrack,
    previousTrack,
    cycleRepeatMode,
  });

  async function sendRemoteCommand(command: string) {
    if (!terminalConnected) {
      throw new Error("SSHに接続されていません");
    }

    await invoke("terminal_write", {
      data: `${command}\n`,
    });
  }

  async function startRemotePlayer() {
    try {
      await sendRemoteCommand(
        "mkdir -p /run/user/$(id -u)/rsmusic && " +
        "nohup env XDG_RUNTIME_DIR=/run/user/$(id -u) " +
        "PULSE_SERVER=unix:/run/user/$(id -u)/pulse/native " +
        "mpv --idle=yes --no-video --no-terminal " +
        "--input-ipc-server=/run/user/$(id -u)/rsmusic/mpv.sock " +
        "</dev/null >/tmp/rsmusic-mpv.log 2>&1 &"
      );

      setSshMessage("リモートmpvの起動コマンドを送信しました");
    } catch (error) {
      setSshMessage(`リモートmpv起動エラー: ${String(error)}`);
    }
  }

  async function playRemoteUrl(targetUrl: string) {
    if (!targetUrl.trim()) {
      setMessage("再生URLを入力してください");
      return;
    }

    try {
      const encodedUrl = btoa(
        String.fromCharCode(...new TextEncoder().encode(targetUrl))
      );

      await sendRemoteCommand(
        `python3 -c "import socket,json,base64; s=socket.socket(socket.AF_UNIX); s.connect('/run/user/$(id -u)/rsmusic/mpv.sock'); s.sendall((json.dumps({'command':['loadfile',base64.b64decode('${encodedUrl}').decode(),'replace']})+'\\\\n').encode()); s.close()"`
      );

      setMessage("リモートPCに再生コマンドを送信しました");
    } catch (error) {
      setMessage(`リモート再生エラー: ${String(error)}`);
    }
  }

  async function sendRemoteMpvCommand(command: (string | boolean | number)[]) {
    const encoded = btoa(
      JSON.stringify({
        command,
        request_id: 1,
      })
    );

    await sendRemoteCommand(
      `python3 -c "import socket,base64; s=socket.socket(socket.AF_UNIX); s.connect('/run/user/$(id -u)/rsmusic/mpv.sock'); f=s.makefile('r'); s.sendall(base64.b64decode('${encoded}')+b'\\\\n'); print('RSMUSIC_COMMAND:'+f.readline().strip()); s.close()"`
    );
  }

  async function refreshRemoteStatus() {
    try {
      await sendRemoteCommand(
        "python3 -c \"import socket,json; s=socket.socket(socket.AF_UNIX); s.connect('/run/user/$(id -u)/rsmusic/mpv.sock'); f=s.makefile('r'); get=lambda p: (s.sendall((json.dumps({'command':['get_property',p]})+chr(10)).encode()),json.loads(f.readline()).get('data'))[1]; idle=get('idle-active'); paused=get('pause'); title=get('media-title'); pos=get('time-pos'); dur=get('duration'); vol=get('volume'); eof=get('eof-reached'); print('RSMUSIC_STATUS:'+json.dumps({'playing':not idle,'paused':bool(paused),'title':title,'position':pos,'duration':dur,'volume':vol,'eof_reached':bool(eof)})); s.close()\""
      );
    } catch (error) {
      console.error("リモートmpv状態取得エラー:", error);
    }
  }

  async function checkRemotePlayer() {
    try {
      await sendRemoteCommand(
        "if [ -S /run/user/$(id -u)/rsmusic/mpv.sock ]; then " +
        "echo '[RSmusic] Remote mpv is ready'; " +
        "else echo '[RSmusic] Remote mpv is not running'; fi"
      );

      setSshMessage("リモートmpvの状態確認コマンドを送信しました");
    } catch (error) {
      setSshMessage(`状態確認エラー: ${String(error)}`);
    }
  }

  async function fetchYouTubePlaylist() {
    if (!playlistUrl.trim()) return;

    setPlaylistLoading(true);
    setPlaylistError("");
    setPlaylistInfo(null);

    try {
      const result = await invoke<YouTubePlaylist>(
        "get_youtube_playlist",
        { url: playlistUrl.trim() }
      );

      setPlaylistInfo(result);
    } catch (error) {
      setPlaylistError(String(error));
    } finally {
      setPlaylistLoading(false);
    }
  }

  async function addPlaylistToQueue() {
    if (!playlistInfo) return;

    const tracks: Track[] = playlistInfo.entries
      .filter(
        (entry): entry is { id: string; title: string | null } =>
          typeof entry.id === "string" && entry.id.length > 0
      )
      .map((entry) => ({
        id: crypto.randomUUID(),
        title: entry.title || entry.id,
        artist: playlistInfo.uploader || "Unknown Artist",
        url: `https://www.youtube.com/watch?v=${entry.id}`,
        thumbnail: `https://i.ytimg.com/vi/${entry.id}/hqdefault.jpg`,
      }));

    const batchSize = 20;

    try {
      for (let i = 0; i < tracks.length; i += batchSize) {
        const batch = tracks.slice(i, i + batchSize);

        await invoke<number>("save_queue_batch", {
          tracks: batch,
        });
      }

      addTracks(tracks);
      setMessage(`${tracks.length}曲を保存してキューに追加しました`);
    } catch (error) {
      setMessage(`キュー保存エラー: ${String(error)}`);
    }
  }

  async function refreshStatus() {
    try {
      const result = await invoke<MpvStatus>("mpv_get_status");
      setStatus(result);
    } catch {
      // mpvが起動していない場合は次の更新を待つ
    }
  }

  async function reloadCurrentTrack() {
    if (!lastPlayedUrl) {
      setMessage("再生履歴がありません");
      return;
    }

    setLoading(true);

    try {
      if (playbackTarget === "remote") {
        await playRemoteUrl(lastPlayedUrl);
        await refreshRemoteStatus();
      } else {
        await invoke("mpv_play", { url: lastPlayedUrl });
        await refreshStatus();
      }

      setMessage("曲を最初から再生しました");
    } catch (error) {
      setMessage(`再読み込みエラー: ${String(error)}`);
    } finally {
      setLoading(false);
    }
  }

  async function execute(command: string) {
    setLoading(true);

    try {
      await invoke(command);
      await refreshStatus();
      setMessage("プレーヤーを更新しました");
    } catch (error) {
      setMessage(`エラー: ${String(error)}`);
    } finally {
      setLoading(false);
    }
  }

  async function playUrl(event?: React.FormEvent) {
    event?.preventDefault();

    const targetUrl = url.trim();

    if (!targetUrl) {
      setMessage("再生URLを入力してください");
      return;
    }

    const track: Track = {
      id: crypto.randomUUID(),
      title: targetUrl,
      artist: "Unknown Artist",
      url: targetUrl,
      thumbnail: getYouTubeThumbnail(targetUrl),
    };

    setLoading(true);

    try {
      if (playbackTarget === "remote") {
        await playRemoteUrl(targetUrl);
      } else {
        await invoke("mpv_play", { url: targetUrl });
      }
      setLastPlayedUrl(targetUrl);
      addTrack(track);
      setMessage("キューに追加して再生を開始しました");
      await refreshStatus();
    } catch (error) {
      setMessage(`再生エラー: ${String(error)}`);
    } finally {
      setLoading(false);
    }
  }

  function addUrlToQueue() {
    const targetUrl = url.trim();

    if (!targetUrl) {
      setMessage("追加するURLを入力してください");
      return;
    }

    const track: Track = {
      id: crypto.randomUUID(),
      title: targetUrl,
      artist: "Unknown Artist",
      url: targetUrl,
      thumbnail: getYouTubeThumbnail(targetUrl),
    };

    addTrack(track);
    setMessage("再生キューに追加しました");
    setUrl("");
  }

  async function handlePlaybackEnded() {
    if (eofHandledRef.current) return;
    eofHandledRef.current = true;

    if (!currentTrack || queue.length === 0) return;

    try {
      let track: Track | null = null;

      if (repeatMode === "one") {
        track = currentTrack;
      } else {
        track = nextTrack();
      }

      if (!track) {
        setMessage("キューの最後まで再生しました");
        return;
      }

      if (playbackTarget === "remote") {
        await playRemoteUrl(track.url);
      } else {
        await invoke("mpv_play", { url: track.url });
      }

      setLastPlayedUrl(track.url);
      setMessage(`自動再生中: ${track.title}`);
    } catch (error) {
      setMessage(`自動再生エラー: ${String(error)}`);
    }
  }

  async function playNextTrack() {
    const track = nextTrack();

    if (!track) {
      setMessage("次の曲はありません");
      return;
    }

    setLoading(true);

    try {
      if (playbackTarget === "remote") {
        await playRemoteUrl(track.url);
        await refreshRemoteStatus();
      } else {
        await invoke("mpv_play", { url: track.url });
        await refreshStatus();
      }

      setLastPlayedUrl(track.url);
      setMessage(`次の曲を再生中: ${track.title}`);
    } catch (error) {
      setMessage(`次の曲の再生エラー: ${String(error)}`);
    } finally {
      setLoading(false);
    }
  }

  async function playPreviousTrack() {
    const track = previousTrack();

    if (!track) {
      setMessage("前の曲はありません");
      return;
    }

    setLoading(true);

    try {
      if (playbackTarget === "remote") {
        await playRemoteUrl(track.url);
        await refreshRemoteStatus();
      } else {
        await invoke("mpv_play", { url: track.url });
        await refreshStatus();
      }

      setLastPlayedUrl(track.url);
      setMessage(`前の曲を再生中: ${track.title}`);
    } catch (error) {
      setMessage(`前の曲の再生エラー: ${String(error)}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setInterval> | undefined;

    async function initialize() {
      try {
        await invoke("mpv_start");

        if (!active) return;

        setMessage("プレーヤー接続済み");
        await refreshStatus();

        timer = setInterval(() => {
          if (active) refreshStatus();
        }, 1000);
      } catch (error) {
        if (active) {
          setMessage(`mpv起動エラー: ${String(error)}`);
        }
      }
    }

    initialize();

    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (playbackTarget !== "remote" || !terminalConnected) {
      return;
    }

    refreshRemoteStatus();

    const timer = setInterval(() => {
      refreshRemoteStatus();
    }, 1000);

    return () => clearInterval(timer);
  }, [playbackTarget, terminalConnected]);

  const activeStatus = playbackTarget === "remote" ? remoteStatus : status;

  useEffect(() => {
    if (activeStatus?.playing) {
      eofHandledRef.current = false;
    }

    if (activeStatus?.eof_reached && !eofHandledRef.current) {
      void handlePlaybackEnded();
    }
  }, [activeStatus?.playing, activeStatus?.eof_reached]);

  const progress =
    activeStatus?.position != null && activeStatus?.duration
      ? Math.min(100, Math.max(0, (activeStatus.position / activeStatus.duration) * 100))
      : 0;

  const currentTitle = activeStatus?.title || "再生待機中";
  const isPlaying = activeStatus?.playing && !activeStatus?.paused;

  const navigation: { id: Page; icon: string; label: string }[] = [
    { id: "home", icon: "⌂", label: "ホーム" },
    { id: "search", icon: "⌕", label: "検索" },
    { id: "queue", icon: "☷", label: "再生キュー" },
    { id: "library", icon: "▤", label: "ライブラリ" },
    { id: "playlists", icon: "♫", label: "プレイリスト" },
    { id: "ssh", icon: "⌁", label: "SSH接続" },
  ];

  useEffect(() => {
    if (page !== "ssh" || !terminalContainerRef.current) {
      return;
    }

    const terminal = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'monospace',
      theme: {
        background: "#101820",
        foreground: "#e5e7eb",
        cursor: "#8fe3a0",
      },
      convertEol: true,
    });

    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    terminal.open(terminalContainerRef.current);
    fitAddon.fit();

    terminalRef.current = terminal;
    fitAddonRef.current = fitAddon;

    let disposed = false;
    let unlistenOutput: (() => void) | undefined;
    let unlistenClosed: (() => void) | undefined;

    terminal.writeln("RSmusic SSH Terminal");
    terminal.writeln("接続ボタンを押してSSHセッションを開始してください。");
    terminal.writeln("");

    listen<string>("terminal-output", (event) => {
      terminal.write(event.payload);

      remoteStatusBufferRef.current += event.payload;

      const marker = "RSMUSIC_STATUS:";
      const buffer = remoteStatusBufferRef.current;
      const markerIndex = buffer.lastIndexOf(marker);

      if (markerIndex === -1) {
        remoteStatusBufferRef.current = buffer.slice(-256);
        return;
      }

      const lineEnd = buffer.indexOf("\n", markerIndex);

      if (lineEnd === -1) {
        return;
      }

      const jsonText = buffer
        .slice(markerIndex + marker.length, lineEnd)
        .trim();

      try {
        const parsed = JSON.parse(jsonText) as MpvStatus;
        setRemoteStatus(parsed);
      } catch (error) {
        console.error("リモートmpv状態解析エラー:", error);
      }

      remoteStatusBufferRef.current = buffer.slice(lineEnd + 1);
    }).then((unlisten) => {
      if (disposed) unlisten();
      else unlistenOutput = unlisten;
    });

    listen("terminal-closed", () => {
      setTerminalConnected(false);
      setTerminalMessage("SSHセッションが終了しました");
      terminal.writeln("\r\n[SSH session closed]");
    }).then((unlisten) => {
      if (disposed) unlisten();
      else unlistenClosed = unlisten;
    });

    terminal.onData((data) => {
      invoke("terminal_write", { data }).catch(() => {});
    });

    const handleResize = () => {
      fitAddon.fit();

      const dimensions = fitAddon.proposeDimensions();
      if (dimensions) {
        invoke("terminal_resize", {
          cols: dimensions.cols,
          rows: dimensions.rows,
        }).catch(() => {});
      }
    };

    window.addEventListener("resize", handleResize);

    return () => {
      disposed = true;
      unlistenOutput?.();
      unlistenClosed?.();
      window.removeEventListener("resize", handleResize);
      terminal.dispose();
      terminalRef.current = null;
      fitAddonRef.current = null;
    };
  }, [page]);



  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">R</div>
          <span>RSmusic</span>
        </div>

        <div className="nav-label">MENU</div>

        <nav className="navigation">
          {navigation.map((item) => (
            <button
              key={item.id}
              className={`nav-item ${page === item.id ? "active" : ""}`}
              onClick={() => setPage(item.id)}
            >
              <span className="nav-icon">{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>

        <div className="sidebar-divider" />

        <div className="nav-label">YOUR COLLECTION</div>

        <button
          className="nav-item"
          onClick={() => setPage("playlists")}
        >
          <span className="nav-icon">＋</span>
          プレイリストを作成
        </button>

        <div className="sidebar-bottom">
          <div className="connection-indicator">
            <span className="status-dot" />
            <span>mpv player</span>
          </div>
          <span className="sidebar-version">RSmusic Player · 0.1.0</span>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="history-buttons">
            <button className="circle-button" title="戻る">‹</button>
            <button className="circle-button" title="進む">›</button>
          </div>

          <div className="topbar-search">
            <span>⌕</span>
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                if (page !== "search") setPage("search");
              }}
              placeholder="曲名、アーティストを検索"
            />
          </div>

          <div className="profile">
            <div className="profile-avatar">Z</div>
            <span>Local User</span>
          </div>
        </header>

        <div className="content">
          {page === "home" && (
            <>
              <section className="welcome-section">
                <div>
                  <div className="eyebrow">YOUR PERSONAL MUSIC SPACE</div>
                  <h1>音楽を、もっと自由に。</h1>
                  <p>
                    自分の好きな音楽を、自分の環境で楽しもう。
                  </p>
                </div>
                <div className="hero-artwork-area">
                  <div
                    className={`hero-artwork ${
                      isArtworkRotating
                        ? rotationSpeed === "fast"
                          ? "rotating-fast"
                          : "rotating"
                        : ""
                    }`}
                  >
                    {currentTrack?.thumbnail ? (
                      <img
                        src={currentTrack.thumbnail}
                        alt={currentTrack.title}
                      />
                    ) : (
                      <span>♫</span>
                    )}
                  </div>

                  <button
                    className={`artwork-toggle ${isArtworkRotating ? "active" : ""}`}
                    onClick={() => setIsArtworkRotating((value) => !value)}
                    title={isArtworkRotating ? "回転を停止" : "ジャケットを回転"}
                  >
                    {isArtworkRotating ? "Ⅱ 停止" : "▶ 回転"}
                  </button>
                  <button
                    className="artwork-toggle"
                    onClick={() =>
                      setRotationSpeed((speed) =>
                        speed === "normal" ? "fast" : "normal"
                      )
                    }
                  >
                    {rotationSpeed === "normal" ? "⚡ 超高速回転" : "🐢 通常速度"}
                  </button>
                </div>
              </section>

              <section className="section">
                <div className="section-heading">
                  <div>
                    <div className="eyebrow">PLAYBACK DEVICE</div>
                    <h2>再生先</h2>
                  </div>
                </div>

                <div className="terminal-actions">
                  <button
                    className={`primary-button ${
                      playbackTarget === "local" ? "active" : ""
                    }`}
                    onClick={() => setPlaybackTarget("local")}
                  >
                    このPC
                  </button>

                  <button
                    className={`primary-button ${
                      playbackTarget === "remote" ? "active" : ""
                    }`}
                    onClick={() => setPlaybackTarget("remote")}
                    disabled={!terminalConnected}
                  >
                    Archcraft Remote
                  </button>
                </div>
              </section>

              <section className="section">
                <div className="section-heading">
                  <div>
                    <div className="eyebrow">GET STARTED</div>
                    <h2>音楽を再生する</h2>
                  </div>
                </div>

                <div className="url-card">
                  <div className="url-card-icon">▶</div>
                  <div className="url-card-content">
                    <h3>URLから再生</h3>
                    <p>
                      音声ファイルや動画のURLを入力して再生できます。
                    </p>
                    <form className="url-form" onSubmit={playUrl}>
                      <input
                        value={url}
                        onChange={(event) => setUrl(event.target.value)}
                        placeholder="https://example.com/audio.mp3"
                      />
                      <button type="submit" disabled={loading}>
                        ▶ 再生する
                      </button>

                      <button
                        type="button"
                        className="queue-add-button"
                        onClick={addUrlToQueue}
                      >
                        ＋ キューに追加
                      </button>
                    </form>
                  </div>
                </div>
              </section>

              <section className="section">
                <div className="section-heading">
                  <div>
                    <div className="eyebrow">YOUR PLAYER</div>
                    <h2>プレーヤーの状態</h2>
                  </div>
                </div>

                <div className="status-card">
                  <div className="status-art">
                    {currentTrack?.thumbnail ? (
                      <img
                        src={currentTrack.thumbnail}
                        alt={currentTrack.title}
                      />
                    ) : (
                      "♫"
                    )}
                  </div>
                  <div className="status-details">
                    <span className="status-label">NOW PLAYING</span>
                    <h3>{currentTitle}</h3>
                    <p>
                      {isPlaying
                        ? "現在再生中"
                        : activeStatus?.paused
                          ? "一時停止中"
                          : "再生待機中"}
                    </p>
                  </div>
                  <div className="status-time">
                    {formatTime(activeStatus?.position ?? null)}
                    <span> / </span>
                    {formatTime(activeStatus?.duration ?? null)}
                  </div>
                </div>
              </section>
            </>
          )}

          {page === "search" && (
            <section className="page-section">
              <div className="eyebrow">DISCOVER</div>
              <h1>検索</h1>
              <div className="search-large">
                <span>⌕</span>
                <input
                  autoFocus
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="曲名やアーティストを検索..."
                />
              </div>

              <div className="coming-soon">
                <div className="coming-icon">♫</div>
                <h2>{query ? `「${query}」を検索` : "音楽を探そう"}</h2>
                <p>
                  YouTube検索との連携は次の開発ステップで実装します。
                  現在はURLを指定して再生できます。
                </p>
                <button className="primary-button" onClick={() => setPage("home")}>
                  URLから再生する
                </button>
              </div>
            </section>
          )}

          {page === "library" && (
            <section className="page-section">
              <div className="eyebrow">YOUR MUSIC</div>
              <h1>ライブラリ</h1>
              <div className="empty-state">
                <div className="empty-icon">▤</div>
                <h2>ライブラリはまだ空です</h2>
                <p>
                  お気に入りや再生履歴をここに表示できるようにしていきます。
                </p>
              </div>
            </section>
          )}

          {page === "playlists" && (
            <section className="page-section">
              <div className="eyebrow">YOUTUBE COLLECTION</div>
              <h1>プレイリスト</h1>

              <form
                className="url-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void fetchYouTubePlaylist();
                }}
              >
                <input
                  type="url"
                  value={playlistUrl}
                  onChange={(event) => setPlaylistUrl(event.target.value)}
                  placeholder="YouTubeプレイリストURL"
                  required
                />

                <button
                  className="primary-button"
                  type="submit"
                  disabled={playlistLoading}
                >
                  {playlistLoading ? "取得中..." : "取得"}
                </button>
              </form>

              {playlistError && (
                <p className="error-message">{playlistError}</p>
              )}

              {playlistInfo && (
                <div className="playlist-result">
                  <h2>{playlistInfo.title || "YouTube Playlist"}</h2>

                  <p>
                    {playlistInfo.uploader || "Unknown Artist"}
                    {" · "}
                    {playlistInfo.entries.length}曲
                  </p>

                  <button
                    className="primary-button"
                    onClick={addPlaylistToQueue}
                  >
                    ♫ 全曲をキューに追加
                  </button>

                  <div className="queue-list">
                    {playlistInfo.entries.map((entry, index) => (
                      <div className="queue-item" key={entry.id ?? index}>
                        <div className="queue-art">
                          {entry.id ? (
                            <img
                              src={`https://i.ytimg.com/vi/${entry.id}/hqdefault.jpg`}
                              alt=""
                            />
                          ) : (
                            "♫"
                          )}
                        </div>

                        <div className="queue-info">
                          <div className="queue-title">
                            {entry.title || entry.id || "不明な動画"}
                          </div>
                          <div className="queue-artist">
                            {playlistInfo.uploader}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
          {page === "queue" && (
            <section className="page-section">
              <div className="eyebrow">UP NEXT</div>
              <h1>再生キュー</h1>

              <div className="queue-header">
                <span>{queue.length} 曲</span>

                {queue.length > 0 && (
                  <button
                    className="artwork-toggle"
                    onClick={clearQueue}
                  >
                    キューをクリア
                  </button>
                )}
              </div>

              {queue.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-icon">☷</div>
                  <h2>再生キューは空です</h2>
                  <p>プレイリストやホームから曲を追加できます。</p>
                </div>
              ) : (
                <div className="queue-list">
                  {queue.map((track, index) => (
                    <div
                      className={`queue-item ${
                        index === currentIndex ? "active" : ""
                      }`}
                      key={track.id}
                    >
                      <div className="queue-art">
                        {track.thumbnail ? (
                          <img src={track.thumbnail} alt={track.title} />
                        ) : (
                          "♫"
                        )}
                      </div>

                      <div className="queue-info">
                        <div className="queue-title">{track.title}</div>
                        <div className="queue-artist">{track.artist}</div>
                      </div>

                      {index === currentIndex && (
                        <span className="status-label">CURRENT</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
            {page === "ssh" && (
              <section className="page-section">
                <div className="eyebrow">REMOTE CONNECTION</div>
                <h1>SSH接続</h1>

                <div className="url-card">
                  <div className="url-card-icon">⌁</div>
                  <div className="url-card-content">
                    <h3>接続先設定</h3>
                    <p>Tailscale IPまたはホスト名を入力してください。</p>

                    <div className="ssh-form">
                      <label>
                        ホスト名 / IP
                        <input
                          value={sshHost}
                          onChange={(e) => setSshHost(e.target.value)}
                          placeholder="100.x.x.x"
                        />
                      </label>

                      <label>
                        ユーザー名
                        <input
                          value={sshUsername}
                          onChange={(e) => setSshUsername(e.target.value)}
                        />
                      </label>

                      <label>
                        ポート
                        <input
                          type="number"
                          value={sshPort}
                          onChange={(e) => setSshPort(e.target.value)}
                        />
                      </label>

                      <label>
                        パスワード
                        <input
                          type="password"
                          value={sshPassword}
                          onChange={(e) => setSshPassword(e.target.value)}
                          placeholder="SSH password"
                          autoComplete="off"
                        />
                      </label>

                      <button
                        className="primary-button"
                        onClick={testSshConnection}
                        disabled={sshLoading}
                      >
                        {sshLoading ? "接続確認中..." : "SSH接続テスト"}
                    </button>

                    <button
                      className="primary-button"
                      onClick={fetchRemoteInfo}
                      disabled={remoteInfoLoading || sshLoading}
                    >
                      {remoteInfoLoading ? "取得中..." : "リモート環境情報を取得"}
                    </button>

                    {remoteInfo && (
                      <pre className="remote-info">
                        {remoteInfo}
                      </pre>
                    )}
                    </div>

                    <p>
                      {sshConnected ? "● 接続成功" : "● 未接続"}
                    </p>
                    {sshMessage && <p>{sshMessage}</p>}
                  </div>
              </div>
              <div className="url-card terminal-card">
                <div className="url-card-content">
                  <h3>SSH Terminal</h3>
                  <p>
                    接続後、ここからリモートPCのシェルを操作できます。
                    初回接続時のfingerprint確認やパスワード入力も可能です。
                  </p>

                  <div className="terminal-actions">
                    <button
                      className="primary-button"
                      onClick={connectTerminal}
                      disabled={terminalConnected}
                    >
                      {terminalConnected ? "接続中" : "ターミナル接続"}
                    </button>
                    <button
                      className="primary-button"
                      onClick={startRemotePlayer}
                      disabled={!terminalConnected}
                    >
                      ▶ リモートmpv起動
                    </button>

                    <button
                      className="primary-button"
                      onClick={checkRemotePlayer}
                      disabled={!terminalConnected}
                    >
                      状態確認
                    </button>


                    <button
                      className="primary-button"
                      onClick={disconnectTerminal}
                      disabled={!terminalConnected}
                    >
                      切断
                    </button>
                  </div>

                  {terminalMessage && <p>{terminalMessage}</p>}

                  <div
                    className="terminal-container"
                    ref={terminalContainerRef}
                  />
                </div>
              </div>
              </section>
            )}
        </div>

        <footer className="player-bar">
          <div className="player-track">
            <div className="mini-art">
              {currentTrack?.thumbnail ? (
                <img
                  src={currentTrack.thumbnail}
                  alt={currentTrack.title}
                />
              ) : (
                "♫"
              )}
            </div>
            <div className="track-info">
              <strong>{currentTitle}</strong>
              <span>{activeStatus?.playing ? "mpv playback" : "No track playing"}</span>
            </div>
          </div>

          <div className="player-controls">
            <div className="control-buttons">

              <button
                className={`control-button ${repeatMode !== "off" ? "active" : ""}`}
                title={`リピート: ${repeatMode.toUpperCase()}`}
                onClick={cycleRepeatMode}
              >
                {repeatMode === "one" ? "↻¹" : "↻"}
              </button>

              <button
                className="control-button"
                title="前の曲"
                onClick={playPreviousTrack}
                disabled={loading || queue.length === 0}
              >
                ◀
              </button>

              <button
                className="control-button"
                title="現在の曲を最初から再生"
                onClick={reloadCurrentTrack}
                disabled={loading}
              >
                ⟳
              </button>

              <button
                className="control-button"
                title="停止"
                onClick={async () => {
                  try {
                    if (playbackTarget === "remote") {
                      await sendRemoteMpvCommand(["stop"]);
                      setMessage("リモート再生を停止しました");
                    } else {
                      await execute("mpv_stop");
                    }
                  } catch (error) {
                    setMessage(`停止エラー: ${String(error)}`);
                  }
                }}
                disabled={loading}
              >
                ■
              </button>

              <button
                className="play-button"
                title={activeStatus?.paused ? "再開" : "一時停止"}
                onClick={async () => {
                  try {
                    if (playbackTarget === "remote") {
                      await sendRemoteMpvCommand([
                        "set_property",
                        "pause",
                        !activeStatus?.paused,
                      ]);

                      setMessage(
                        activeStatus?.paused
                          ? "リモート再生を再開しました"
                          : "リモート再生を一時停止しました"
                      );
                    } else {
                      await execute(activeStatus?.paused ? "mpv_resume" : "mpv_pause");
                    }
                  } catch (error) {
                    setMessage(`再生操作エラー: ${String(error)}`);
                  }
                }}
                disabled={loading || !activeStatus?.playing}
              >
                {activeStatus?.paused ? "▶" : "Ⅱ"}
              </button>

              <button
                className="control-button"
                title="次の曲"
                onClick={playNextTrack}
                disabled={loading || currentIndex >= queue.length - 1 && repeatMode !== "all"}
              >
                ▶|
              </button>
            </div>

            <div className="progress-row">
              <span>{formatTime(activeStatus?.position ?? null)}</span>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <span>{formatTime(activeStatus?.duration ?? null)}</span>
            </div>
          </div>

          <div className="player-extra">
            <span className={`live-dot ${isPlaying ? "playing" : ""}`} />
            <span>{isPlaying ? "PLAYING" : "IDLE"}</span>
          </div>
        </footer>
      </main>

      <div className="toast">{message}</div>
    </div>
  );
}

export default App;
