import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

let vite, createTeamChatPip;
const first = { id: "dQw4w9WgXcQ", startSeconds: 20 };
const second = { id: "M7lc1UVf-VE", startSeconds: 0 };

before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false, appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null }, logLevel: "silent",
  });
  ({ createTeamChatPip } = await vite.ssrLoadModule("/src/teamChatPip.ts"));
});
after(async () => { await vite?.close(); });

test("resets the old workspace before opening the new workspace's video", async () => {
  const calls = [];
  const requested = Promise.withResolvers();
  const opened = Promise.withResolvers();
  const pip = createTeamChatPip(async (command, args) => {
    calls.push([command, args?.videoId]);
    if (args?.videoId === first.id) {
      requested.resolve();
      await opened.promise;
    }
  });

  const firstOpen = pip.open(first, true);
  await requested.promise;
  const skipped = pip.open(first, true);
  const reset = pip.reset();
  const newWorkspace = pip.open(second, false);
  opened.resolve();
  await Promise.all([firstOpen, skipped, reset, newWorkspace]);

  assert.deepEqual(calls, [
    ["team_chat_pip_open", first.id],
    ["team_chat_pip_reset", undefined],
    ["team_chat_pip_open", second.id],
  ]);
});

test("retries a failed scope reset before permitting another open", async () => {
  const calls = [];
  let resetFails = true;
  const pip = createTeamChatPip(async (command) => {
    calls.push(command);
    if (command === "team_chat_pip_reset" && resetFails) throw new Error("IPC unavailable");
  });
  await pip.open(first, true);
  await assert.rejects(pip.reset(), /IPC unavailable/);
  await assert.rejects(pip.open(second, false), /IPC unavailable/);
  resetFails = false;
  await pip.open(second, false);
  assert.deepEqual(calls, [
    "team_chat_pip_open", "team_chat_pip_reset", "team_chat_pip_reset",
    "team_chat_pip_reset", "team_chat_pip_open",
  ]);
});
