import assert from "node:assert/strict";
import test from "node:test";
import { kobidestekDecimal, kobidestekStatus } from "../src/kobidestekSales.ts";
import { canWriteWorkspace, proposeSalesRole } from "../src/salesWorkspaceAccess.ts";

test("only observed KOBİ Destek statuses map to Inside Manager", () => {
  assert.equal(kobidestekStatus("19"), "sent");
  assert.equal(kobidestekStatus("20"), "won");
  assert.equal(kobidestekStatus("0"), null);
});

test("legacy price arithmetic does not fabricate missing or ambiguous values", () => {
  assert.equal(kobidestekDecimal("30.50") * kobidestekDecimal("2"), 61);
  assert.equal(kobidestekDecimal("0"), 0);
  for (const unknown of [null, "", "1,000", "1,20", "$5", "Infinity"]) {
    assert.equal(kobidestekDecimal(unknown), null);
  }
});

test("dashboard-only and partial grants do not expand into sales access", () => {
  assert.equal(proposeSalesRole({ customer: [], daily_offer: [], dashboard: ["read"] }), "none");
  assert.equal(proposeSalesRole({ customer: ["read"], daily_offer: [] }), "review");
  assert.equal(proposeSalesRole({ customer: ["read"], daily_offer: ["read"] }), "viewer");
  const full = ["read", "write", "update", "delete"];
  assert.equal(proposeSalesRole({ customer: full, daily_offer: full }), "editor");
  assert.equal(canWriteWorkspace("viewer"), false);
  assert.equal(canWriteWorkspace("editor"), true);
  assert.equal(canWriteWorkspace("owner"), true);
});
