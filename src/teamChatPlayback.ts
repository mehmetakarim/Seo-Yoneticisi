import type { YouTubeVideo } from "./teamChatLinks";

const lastPositions = 64;
const maxSeconds = 0xFFFF_FFFF;

function playbackKey(video: YouTubeVideo) {
  return `${video.id}:${video.startSeconds}`;
}

export function readPlaybackProgress(
  event: Pick<MessageEvent, "source" | "origin" | "data">,
  frame: Window | null,
  origin: string,
  videoId: string,
) {
  if (!frame || !origin || event.source !== frame || event.origin !== origin) return null;
  const { type, id, seconds, ended } = event.data ?? {};
  if (type !== "inside-manager:youtube-progress" || id !== videoId ||
      !Number.isFinite(seconds) || seconds < 0 || seconds > maxSeconds || typeof ended !== "boolean") return null;
  return { seconds: Math.floor(seconds), ended };
}

export function createPlaybackPositions() {
  const positions = new Map<string, number>();
  return {
    start(video: YouTubeVideo) {
      return positions.get(playbackKey(video)) ?? video.startSeconds;
    },
    update(video: YouTubeVideo, progress: { seconds: number; ended: boolean }) {
      const key = playbackKey(video);
      positions.delete(key);
      if (progress.ended) return;
      if (positions.size >= lastPositions) {
        const oldest = positions.keys().next().value;
        if (oldest !== undefined) positions.delete(oldest);
      }
      positions.set(key, progress.seconds);
    },
    clear() {
      positions.clear();
    },
  };
}
