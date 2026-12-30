import { test } from "node:test";
import assert from "node:assert/strict";
import { INTRO_DAY_KEY, introDue, markIntroPlayed, setIntroEnabled } from "../src/intro.ts";

function storage() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); }, data };
}

test("açılış animasyonu günde bir kez oynar", () => {
  const store = storage();
  const morning = new Date(2026, 11, 30, 9, 0);
  assert.equal(introDue(store, morning), true);
  markIntroPlayed(store, morning);
  assert.equal(store.data.get(INTRO_DAY_KEY), "2026-12-30");
  assert.equal(introDue(store, new Date(2026, 11, 30, 23, 59)), false);
  assert.equal(introDue(store, new Date(2026, 11, 31, 0, 1)), true);
});

test("açılış animasyonu kapatılınca oynamaz, açılınca geri gelir", () => {
  const store = storage();
  const now = new Date(2026, 11, 30, 9, 0);
  setIntroEnabled(store, false);
  assert.equal(introDue(store, now), false);
  setIntroEnabled(store, true);
  assert.equal(introDue(store, now), true);
});
