import { test } from "node:test";
import assert from "node:assert/strict";
import { introEnabled, setIntroEnabled } from "../src/intro.ts";

function storage() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
}

test("açılış animasyonu varsayılan olarak açıktır; kapatılır ve geri açılır", () => {
  const store = storage();
  assert.equal(introEnabled(store), true);
  setIntroEnabled(store, false);
  assert.equal(introEnabled(store), false);
  setIntroEnabled(store, true);
  assert.equal(introEnabled(store), true);
});
