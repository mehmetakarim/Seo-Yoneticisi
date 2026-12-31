import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesOwner, openByOwner, ownerName, OWNER_ALL, OWNER_ME, OWNER_NONE } from "../src/quoteOwners.ts";

const owners = [{ id: "a", name: "Ayşe" }, { id: "b", name: "Burak" }];
const quote = (owner_id: string | null | undefined, status = "sent", grand_total = 100, currency = "TRY") =>
  ({ owner_id, status, grand_total, currency });

test("sahip süzgeci bende, sahipsiz ve kişi seçimini ayırır", () => {
  assert.equal(matchesOwner(quote("a"), OWNER_ALL, "a"), true);
  assert.equal(matchesOwner(quote("a"), OWNER_ME, "a"), true);
  assert.equal(matchesOwner(quote("b"), OWNER_ME, "a"), false);
  assert.equal(matchesOwner(quote(null), OWNER_ME, null), false);
  assert.equal(matchesOwner(quote(null), OWNER_NONE, "a"), true);
  // Sütun eklenmeden önce önbelleğe alınmış teklifte alan hiç yok.
  assert.equal(matchesOwner(quote(undefined), OWNER_NONE, "a"), true);
  assert.equal(matchesOwner(quote("b"), "b", "a"), true);
  assert.equal(matchesOwner(quote("a"), "b", "a"), false);
});

test("ayrılmış üyenin teklifi adsız kalmaz", () => {
  assert.equal(ownerName("a", owners), "Ayşe");
  assert.equal(ownerName(null, owners), "Sahipsiz");
  assert.equal(ownerName("z", owners), "Eski üye");
});

test("açık teklifler kişiye göre toplanır, sahipsizler sonda", () => {
  const rows = openByOwner([
    quote(null), quote("b"), quote("a"), quote("a", "sent", 50, "USD"), quote("a", "sent", 25),
    quote("a", "draft", 999), quote("b", "won", 999),
  ], owners);
  assert.deepEqual(rows, [
    { id: "a", name: "Ayşe", count: 3, totals: [["TRY", 125], ["USD", 50]] },
    { id: "b", name: "Burak", count: 1, totals: [["TRY", 100]] },
    { id: null, name: "Sahipsiz", count: 1, totals: [["TRY", 100]] },
  ]);
});
