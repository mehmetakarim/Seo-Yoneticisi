import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

let vite, chatBodyParts;

before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false, appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null }, logLevel: "silent",
  });
  ({ chatBodyParts } = await vite.ssrLoadModule("/src/teamChatLinks.ts"));
});
after(async () => { await vite?.close(); });

test("preserves the message and keeps sentence punctuation outside links", () => {
  const body = "Bakınız (https://example.com/section_(en),).\nwww.example.com/katalog!";
  const parts = chatBodyParts(body);
  assert.equal(parts.map((part) => part.text).join(""), body);
  assert.deepEqual(parts.flatMap((part) => part.link ? [part.link.url.href] : []), [
    "https://example.com/section_(en)",
    "https://www.example.com/katalog",
  ]);
});

test("recognizes YouTube forms and timestamps from exact video hosts", () => {
  const id = "dQw4w9WgXcQ";
  const input = [
    [`https://www.youtube.com/watch?v=${id}&t=1m25s`, 85],
    [`https://youtu.be/${id}#t=12s`, 12],
    [`https://m.youtube.com/shorts/${id}`, 0],
    [`https://youtube.com/live/${id}?start=2`, 2],
    [`https://www.youtube-nocookie.com/embed/${id}?start=43`, 43],
  ];
  for (const [url, startSeconds] of input) {
    assert.deepEqual(chatBodyParts(url)[0].link.video, { id, startSeconds });
  }
  for (const url of [
    `https://youtube.com.example.com/watch?v=${id}`, "https://youtu.be/invalid-id",
    `https://youtube.com:444/watch?v=${id}`,
  ]) assert.equal(chatBodyParts(url)[0].link.video, null);
});

test("leaves credential-bearing and non-web URLs as plain text", () => {
  const body = "file:///my-file javascript:alert(1) https://user:pass@example.com";
  assert.deepEqual(chatBodyParts(body), [{ text: body }]);
});
