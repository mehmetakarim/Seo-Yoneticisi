import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

let vite, createPlaybackPositions, readPlaybackProgress;

before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false, appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null }, logLevel: "silent",
  });
  ({ createPlaybackPositions, readPlaybackProgress } = await vite.ssrLoadModule("/src/teamChatPlayback.ts"));
});
after(async () => { await vite?.close(); });

test("resumes the same link and restores its original start after the video ends", () => {
  const positions = createPlaybackPositions();
  const clip = { id: "dQw4w9WgXcQ", startSeconds: 15 };
  const differentLink = { ...clip, startSeconds: 50 };
  assert.equal(positions.start(clip), 15);
  positions.update(clip, { seconds: 37, ended: false });
  assert.equal(positions.start({ ...clip }), 37);
  assert.equal(positions.start(differentLink), 50);
  positions.update(clip, { seconds: 10, ended: false });
  assert.equal(positions.start(clip), 10);
  positions.update(clip, { seconds: 81, ended: true });
  assert.equal(positions.start(clip), 15);
  positions.update(clip, { seconds: 37, ended: false });
  positions.clear();
  assert.equal(positions.start(clip), 15);
});

test("accepts updates only from the active loopback frame for its video", () => {
  const frame = {};
  const origin = "http://127.0.0.1:18472";
  const id = "dQw4w9WgXcQ";
  const data = { type: "inside-manager:youtube-progress", id, seconds: 34.75, ended: false };
  const receive = (event) => readPlaybackProgress(event, frame, origin, id);
  const event = { source: frame, origin, data };
  assert.deepEqual(receive(event), { seconds: 34, ended: false });
  assert.equal(receive({ ...event, origin: "http://127.0.0.1:18473" }), null);
  assert.equal(receive({ ...event, source: {} }), null);
  assert.equal(receive({ ...event, data: { ...data, id: "abcdefghijk" } }), null);
  assert.equal(receive({ ...event, data: { ...data, ended: "false" } }), null);
  for (const seconds of [Infinity, NaN, -1, 0x1_0000_0000, "12"]) {
    assert.equal(receive({ ...event, data: { ...data, seconds } }), null);
  }
});
