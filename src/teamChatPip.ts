import { invoke } from "@tauri-apps/api/core";
import type { YouTubeVideo } from "./teamChatLinks";

export function createTeamChatPip(command = invoke) {
  let queue = Promise.resolve();
  let scope = 0;
  let used = false;
  let resetPending = false;

  function enqueue(action: () => Promise<void>) {
    const operation = queue.then(action);
    queue = operation.catch(() => {});
    return operation;
  }

  async function resetNativePlayer() {
    if (!resetPending) return;
    await command("team_chat_pip_reset");
    resetPending = false;
    used = false;
  }

  return {
    open(video: YouTubeVideo, dark: boolean) {
      const requestScope = scope;
      return enqueue(async () => {
        if (requestScope !== scope) return;
        await resetNativePlayer();
        if (requestScope !== scope) return;
        used = true;
        await command("team_chat_pip_open", {
          videoId: video.id, startSeconds: video.startSeconds, dark,
        });
      });
    },
    reset() {
      scope++;
      if (!used) return Promise.resolve();
      resetPending = true;
      return enqueue(resetNativePlayer);
    },
    setDarkTheme(dark: boolean) {
      const requestScope = scope;
      return enqueue(async () => {
        if (used && requestScope === scope) await command("team_chat_pip_theme", { dark });
      });
    },
  };
}
