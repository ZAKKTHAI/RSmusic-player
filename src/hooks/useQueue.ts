
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Track, RepeatMode } from "../types/music";

type QueueData = {
  tracks: Track[];
  currentIndex: number;
};

export function useQueue() {
  const [queue, setQueue] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>("off");
  const [hydrated, setHydrated] = useState(false);

  const restoreStarted = useRef(false);

  const currentTrack = queue[currentIndex] ?? null;

  // 起動時にキューを復元
  useEffect(() => {
    if (restoreStarted.current) return;
    restoreStarted.current = true;

    invoke<QueueData>("load_queue")
      .then((data) => {
        setQueue(data.tracks);
        setCurrentIndex(
          data.tracks.length === 0
            ? -1
            : Math.max(0, Math.min(data.currentIndex, data.tracks.length - 1))
        );

        console.log(`${data.tracks.length}曲を復元しました`);
      })
      .catch((error) => {
        console.error("キュー復元エラー:", error);
      })
      .finally(() => {
        setHydrated(true);
      });
  }, []);

  // キューと再生位置を自動保存
  useEffect(() => {
    if (!hydrated) return;

    invoke("replace_queue", {
      tracks: queue,
      currentIndex,
    }).catch((error) => {
      console.error("キュー保存エラー:", error);
    });
  }, [queue, currentIndex, hydrated]);

  function addTrack(track: Track) {
    setQueue((previous) => {
      if (previous.length === 0) {
        setCurrentIndex(0);
      }

      return [...previous, track];
    });
  }

  function addTracks(tracks: Track[]) {
    if (tracks.length === 0) return;

    setQueue((previous) => {
      if (previous.length === 0) {
        setCurrentIndex(0);
      }

      return [...previous, ...tracks];
    });
  }

  function nextTrack(): Track | null {
    if (queue.length === 0) return null;

    const nextIndex = currentIndex + 1;

    if (nextIndex < queue.length) {
      setCurrentIndex(nextIndex);
      return queue[nextIndex];
    }

    if (repeatMode === "all") {
      setCurrentIndex(0);
      return queue[0];
    }

    return null;
  }

  function previousTrack(): Track | null {
    if (queue.length === 0) return null;

    if (currentIndex > 0) {
      const previousIndex = currentIndex - 1;
      setCurrentIndex(previousIndex);
      return queue[previousIndex];
    }

    if (repeatMode === "all") {
      const lastIndex = queue.length - 1;
      setCurrentIndex(lastIndex);
      return queue[lastIndex];
    }

    return currentTrack;
  }

  function cycleRepeatMode() {
    setRepeatMode((mode) => {
      if (mode === "off") return "all";
      if (mode === "all") return "one";
      return "off";
    });
  }

  function removeTrack(index: number) {
    setQueue((previous) => {
      const next = previous.filter((_, i) => i !== index);

      setCurrentIndex((current) => {
        if (next.length === 0) return -1;
        if (index < current) return current - 1;
        if (index === current) return Math.min(current, next.length - 1);
        return current;
      });

      return next;
    });
  }

  function clearQueue() {
    setQueue([]);
    setCurrentIndex(-1);
  }

  return {
    queue,
    currentIndex,
    currentTrack,
    repeatMode,
    addTrack,
    addTracks,
    nextTrack,
    previousTrack,
    cycleRepeatMode,
    clearQueue,
    setCurrentIndex,
    removeTrack,
  };
}
