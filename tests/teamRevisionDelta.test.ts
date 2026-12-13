import assert from "node:assert/strict";
import { test } from "node:test";
import { loadRevisionDelta } from "../src/teamRevisionDelta.ts";

test("downloads only new or changed payloads and reconciles deletes", async () => {
  const saved = [{ id: "a", revision: 1 }, { id: "b", revision: 2 }, { id: "deleted", revision: 1 }];
  const index = [{ id: "a", revision: 1 }, { id: "b", revision: 3 }, { id: "new", revision: 1 }];
  const result = await loadRevisionDelta(saved, async () => index, async (ids) => {
    assert.deepEqual(ids, ["b", "new"]);
    return index.filter(({ id }) => ids.includes(id));
  });
  assert.deepEqual(result, index);
  assert.equal(result?.[0], saved[0]);
});

test("does not download unchanged payloads or commit an incomplete snapshot", async () => {
  const saved = [{ id: "a", revision: 1 }];
  assert.deepEqual(await loadRevisionDelta(saved, async () => saved, async () => {
    assert.fail("An unchanged row must not be downloaded");
  }), saved);
  assert.equal(await loadRevisionDelta(saved, async () => [{ id: "a", revision: 2 }], async () => []), null);
  assert.equal(await loadRevisionDelta(saved, async () => null, async () => []), null);
});
