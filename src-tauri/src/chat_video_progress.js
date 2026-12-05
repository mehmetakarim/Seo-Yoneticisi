(() => {
  const frame = document.getElementById("youtube-player");
  const videoId = frame.dataset.videoId;
  let sampling;
  let lastSeconds;

  function sample(player, state) {
    const states = YT.PlayerState;
    const ended = state === states.ENDED;
    if (!ended && state !== states.PLAYING && state !== states.PAUSED) return;
    if (ended && lastSeconds === null) return;

    const videoUrl = player.getVideoUrl();
    if (!videoUrl || new URL(videoUrl).searchParams.get("v") !== videoId) return;
    const seconds = ended ? 0 : Math.floor(player.getCurrentTime());
    if (!Number.isSafeInteger(seconds) || seconds < 0 || seconds > 0xffffffff) return;
    // A newly attached API can report zero before the requested start takes effect.
    if (!ended && (seconds === lastSeconds || (seconds === 0 && lastSeconds === undefined))) return;

    lastSeconds = ended ? null : seconds;
    // WKWebView's tauri:// parent can have an opaque origin. The app checks the
    // exact source window and loopback origin before accepting progress.
    parent.postMessage({ type: "inside-manager:youtube-progress", id: videoId, seconds, ended }, "*");
  }

  window.onYouTubeIframeAPIReady = () => new YT.Player(frame, {
    events: {
      onReady({ target }) {
        const record = () => sample(target, target.getPlayerState());
        record();
        // Polling also captures manual seeks while playback remains paused.
        sampling = window.setInterval(record, 1000);
      },
      onStateChange({ target, data }) {
        sample(target, data);
      },
    },
  });

  window.addEventListener("pagehide", () => window.clearInterval(sampling), { once: true });
})();
