import { invoke } from "@tauri-apps/api/core";

export interface YouTubeVideo {
  id: string;
  startSeconds: number;
}

export interface ChatLink {
  text: string;
  url: URL;
  video: YouTubeVideo | null;
}

interface ChatLinkPreview {
  title: string | null;
  description: string | null;
  image: string | null;
}

type BodyPart = { text: string; link?: ChatLink };

const youtubeHosts = new Set([
  "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
  "youtube-nocookie.com", "www.youtube-nocookie.com",
]);

function playbackOffset(url: URL) {
  const params = new URLSearchParams(url.hash.slice(1));
  const value = url.searchParams.get("t") ?? url.searchParams.get("start") ?? params.get("t") ?? "";
  const duration = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(value);
  const seconds = /^\d+$/.test(value) ? Number(value) :
    duration ? Number(duration[1] ?? 0) * 3600 + Number(duration[2] ?? 0) * 60 + Number(duration[3] ?? 0) : 0;
  return Number.isSafeInteger(seconds) && seconds <= 604_800 ? seconds : 0;
}

function youtubeVideo(url: URL): YouTubeVideo | null {
  if (url.port) return null;
  const [, route = "", parameter] = url.pathname.split("/");
  let id: string | null | undefined;
  if (url.hostname === "youtu.be") id = route;
  else if (youtubeHosts.has(url.hostname)) {
    if (route === "watch") id = url.searchParams.get("v");
    else if (["shorts", "live", "embed", "v"].includes(route)) id = parameter;
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? { id, startSeconds: playbackOffset(url) } : null;
}

function withoutTrailingPunctuation(raw: string) {
  const punctuation = /[.,!?;:…’”]+$/u;
  let text = raw.replace(punctuation, "");
  const pairs = { ")": "(", "]": "[", "}": "{" } as const;
  while (text) {
    const closing = text.slice(-1) as keyof typeof pairs;
    const opening = pairs[closing];
    if (!opening || text.split(closing).length <= text.split(opening).length) break;
    text = text.slice(0, -1).replace(punctuation, "");
  }
  return text;
}

export function chatBodyParts(body: string): BodyPart[] {
  const parts: BodyPart[] = [];
  let offset = 0;
  for (const match of body.matchAll(/\b(?:https?:\/\/|www\.)[^\s<>"'“”]+/giu)) {
    const text = withoutTrailingPunctuation(match[0]);
    const index = match.index ?? offset;
    try {
      const url = new URL(/^www\./i.test(text) ? `https://${text}` : text);
      if (url.username || url.password) continue;
      if (index > offset) parts.push({ text: body.slice(offset, index) });
      parts.push({ text, link: { text, url, video: youtubeVideo(url) } });
      offset = index + text.length;
    } catch {
      // Keep malformed links as regular message text.
    }
  }
  if (offset < body.length) parts.push({ text: body.slice(offset) });
  return parts;
}

const previews = new Map<string, { request: Promise<ChatLinkPreview | null>; expiresAt: number }>();
const previewLimit = 40;

export function loadChatLinkPreview(link: ChatLink) {
  const url = new URL(link.url);
  url.hash = "";
  const key = link.video ? `youtube:${link.video.id}` : url.href;
  const previous = previews.get(key);
  if (previous && previous.expiresAt > Date.now()) return previous.request;

  previews.delete(key);
  if (previews.size >= previewLimit) {
    const first = previews.keys().next().value;
    if (first) previews.delete(first);
  }
  const expiresAt = Date.now() + 60_000;
  const request = invoke<ChatLinkPreview | null>("team_chat_link_preview", {
    url: link.video ? "" : url.href,
    videoId: link.video?.id ?? null,
  }).catch(() => null).then((result) => {
    const current = previews.get(key);
    if (current?.request === request && result) current.expiresAt = Date.now() + 600_000;
    return result;
  });
  previews.set(key, { request, expiresAt });
  return request;
}
