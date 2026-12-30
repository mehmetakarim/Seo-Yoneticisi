import assert from "node:assert/strict";
import test from "node:test";
import { doneByActor, topicCounts, topicOfBucket } from "../src/topics.ts";

test("session work types are grouped into the topics shown on the task list", () => {
  assert.equal(topicOfBucket("no_sales").key, "product");
  assert.equal(topicOfBucket("unknown").key, "seo");
  // Arka uç tür adını bitişik yazar.
  const counts = topicCounts([["soldpage", 2], ["abandoned", 3], ["nosales", 1], ["content", 1], ["leak", 1]]);
  assert.deepEqual(counts.map(({ topic, count }) => [topic.label, count]),
    [["Terk edilen sepet", 3], ["Ürün", 3], ["İçerik fikri", 1], ["SEO", 1]]);
});

test("today's completed work is counted per team member", () => {
  const dayStart = Date.parse("2026-12-30T00:00:00+03:00");
  const row = (actor: string, action: string, occurred_at: string) => ({ actor, action, occurred_at });
  const team = doneByActor([
    row("a", "done", "2026-12-30T08:15:00"), row("a", "done", "2026-12-30T09:00:00+00:00"),
    row("b", "done", "2026-12-29T22:30:00"), // yerel saatle bugün 01:30
    row("b", "done", "2026-12-29T20:59:59"), // dün
    row("a", "dismiss", "2026-12-30T08:00:00"), row("c", "done", "bozuk"),
    row("d", "done", "2026-12-30T07:00:00"),
  ], new Map([["a", "Ayşe"], ["b", " Can "]]), "b", dayStart);
  assert.deepEqual(team, [
    { id: "a", name: "Ayşe", count: 2, me: false },
    { id: "b", name: "Can", count: 1, me: true },
    { id: "d", name: "Ekip üyesi", count: 1, me: false },
  ]);
});
