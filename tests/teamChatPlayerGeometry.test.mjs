import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

let vite, fitPlayerBox, playerHeight, playerWidthRange, resizePlayerBox;

before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false, appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null }, logLevel: "silent",
  });
  ({ fitPlayerBox, playerHeight, playerWidthRange, resizePlayerBox } =
    await vite.ssrLoadModule("/src/teamChatPlayerGeometry.ts"));
});
after(async () => { await vite?.close(); });

const desktop = { width: 1200, height: 720, chromeHeight: 42, borderWidth: 2 };
const box = { x: 300, y: 200, width: 480 };

test("resizes all four corners along the video ratio and holds the opposite corner", () => {
  const sizeChange = 120;
  const heightChange = sizeChange * 9 / 16;
  for (const [corner, xDirection, yDirection] of [
    ["nw", -1, -1], ["ne", 1, -1], ["sw", -1, 1], ["se", 1, 1],
  ]) {
    const next = resizePlayerBox(box, corner, {
      x: sizeChange * xDirection,
      y: heightChange * yDirection,
    }, desktop);
    assert.equal(next.width, box.width + sizeChange, corner);
    assert.equal(playerHeight(next.width, desktop) - playerHeight(box.width, desktop), heightChange, corner);
    assert.equal(next.x, xDirection < 0 ? box.x - sizeChange : box.x, corner);
    assert.equal(next.y, yDirection < 0 ? box.y - heightChange : box.y, corner);
  }
});

test("keeps 480 pixels as the minimum and caps growth at the anchored viewport edges", () => {
  const wide = { ...box, width: 600 };
  assert.deepEqual(resizePlayerBox(wide, "se", { x: -300, y: -200 }, desktop), box);

  const nearRight = { ...box, x: 630 };
  const rightLimit = resizePlayerBox(nearRight, "se", { x: 1000, y: 1000 }, desktop);
  assert.equal(rightLimit.x + rightLimit.width, desktop.width - 16);

  const nearBottom = { ...box, y: 360 };
  const bottomLimit = resizePlayerBox(nearBottom, "se", { x: 1000, y: 1000 }, desktop);
  assert.equal(bottomLimit.y + playerHeight(bottomLimit.width, desktop), desktop.height - 16);
});

test("refits the panel in a narrower or shorter viewport", () => {
  const narrower = { ...desktop, width: 380 };
  assert.deepEqual(playerWidthRange(narrower), { min: 348, max: 348 });
  assert.deepEqual(fitPlayerBox(box, narrower), { x: 16, y: box.y, width: 348 });

  const shorter = { ...desktop, height: 280 };
  const fitted = fitPlayerBox(box, shorter);
  assert.equal(fitted.y, 16);
  assert.equal(playerHeight(fitted.width, shorter), shorter.height - 32);
  assert.ok(fitted.width < 480);
});
