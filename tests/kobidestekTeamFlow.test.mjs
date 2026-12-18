import assert from "node:assert/strict";
import { test } from "node:test";
import { compareSales, mergeSalesSnapshot } from "../src/kobidestekReconciliation.ts";
import { basis, delta, fixture, period } from "./fixtures/kobidestek-sales.mjs";
import {
  actual, apply, asMember, checkpoint, createKobidestekTestDb, owner, periodActual, reverseNewStage, state, viewer, workspace,
} from "../scripts/kobidestek-test-db.mjs";

// Aktarılan kayıtların uygulamanın olağan ekip akışında (üye görünürlüğü, yetki, çevrimdışı
// kuyruktan gelen kayıtlar, durum geçişleri, sonraki aktarım ve geri dönüş) nasıl davrandığını
// doğrular. Canlı veritabanına bağlanmaz; yalnızca yerel PGlite kopyası kullanılır.
const db = { skip: !process.env.KOBI_TEST_PGLITE_PATH && "KOBI_TEST_PGLITE_PATH tanımlı değil" };
const editor = "20000000-0000-4000-8000-000000000003";
const outsider = "20000000-0000-4000-8000-000000000004";
const appQuote = "30000000-0000-4000-8000-000000000001";
const appLine = "30000000-0000-4000-8000-000000000002";
const prep = source => compareSales(source, period, basis).projections;

async function importedDb(t) {
  const db = await createKobidestekTestDb();
  t.after(() => db.close());
  await db.query("insert into auth.users (id) values ($1),($2)", [editor, outsider]);
  await db.query("insert into public.workspace_members (workspace_id,user_id,role) values ($1,$2,'editor')", [workspace, editor]);
  const first = await apply(db, 0, fixture, prep(fixture));
  assert.equal(first.revision, 1);
  return db;
}

const call = async (db, user, query, params) => (await asMember(db, user, query, params)).rows[0];
const quoteBySource = async (db, id) =>
  (await db.query("select * from public.team_quotes where kobidestek_legacy->>'id'=$1", [id])).rows[0];
const syncQuote = (db, user, operation, quote, revision, fields, items) => call(db, user,
  "select public.team_sync_quote($1,$2,$3,$4,$5,$6) as revision",
  [workspace, operation, quote, revision, JSON.stringify(fields), JSON.stringify(items)]);
const newQuote = { no: "T-2026-APP1", currency: "USD", note: "Çevrimdışı oluşturuldu" };
const newItems = [{ id: appLine, name: "Uygulama kalemi", qty: 1, unit_price: 75, tax_rate: 20 }];

test("imported records are visible to members only and read-only for viewers", db, async t => {
  const db = await importedDb(t);
  const counts = user => call(db, user, `select
    (select count(*)::int from public.team_contacts) as contacts,
    (select count(*)::int from public.team_quotes) as quotes,
    (select count(*)::int from public.team_quote_items) as items`);
  // Önceden var olan TEST-019 teklifi + aktarılan iki teklif.
  assert.deepEqual(await counts(viewer), { contacts: 1, quotes: 3, items: 2 });
  assert.deepEqual(await counts(editor), { contacts: 1, quotes: 3, items: 2 });
  assert.deepEqual(await counts(outsider), { contacts: 0, quotes: 0, items: 0 });

  await assert.rejects(() => syncQuote(db, viewer, "40000000-0000-4000-8000-000000000001", appQuote, null, newQuote, newItems),
    /Quote write access denied/);
  const imported = await quoteBySource(db, "11");
  await assert.rejects(() => call(db, viewer, "select public.team_transition_quote($1,$2,$3,'won','') as r",
    [workspace, imported.id, imported.revision]), /Quote write access denied/);
  await assert.rejects(() => call(db, editor, "select public.team_kobidestek_import_state($1) as r", [workspace]),
    /requires a workspace owner/);
  await assert.rejects(() => apply(db, 1, fixture, prep(fixture), editor), /requires a workspace owner/);
  await assert.rejects(() => call(db, viewer, "update public.team_quotes set note='x' where id=$1 returning id", [imported.id]),
    /permission denied/);
});

test("a quote queued offline after the import syncs once and stays out of the reconciliation", db, async t => {
  const db = await importedDb(t);
  const totals = await actual(db);
  const periodTotals = await periodActual(db, period);
  const operation = "40000000-0000-4000-8000-000000000002";

  assert.equal((await syncQuote(db, editor, operation, appQuote, null, newQuote, newItems)).revision, 1);
  // Bağlantı kopup aynı kuyruk tekrar gönderildiğinde ikinci kayıt oluşmaz.
  assert.equal((await syncQuote(db, editor, operation, appQuote, null, newQuote, newItems)).revision, 1);
  assert.equal((await db.query("select count(*)::int as n from public.team_quotes where id=$1", [appQuote])).rows[0].n, 1);
  assert.deepEqual(await actual(db), totals);
  assert.deepEqual(await periodActual(db, period), periodTotals);

  // Aktarılan bir teklif numarası uygulamada yeniden kullanılamaz; yarım kayıt bırakmaz.
  await assert.rejects(() => syncQuote(db, editor, "40000000-0000-4000-8000-000000000003",
    "30000000-0000-4000-8000-000000000003", null, { ...newQuote, no: "TEST-020" }, newItems), { code: "23505" });
  assert.equal((await db.query("select count(*)::int as n from public.team_quotes")).rows[0].n, 4);

  // Sonraki fark aktarımı uygulamadaki teklife dokunmaz; aynı numaralı yeni kaynak teklifi ayrıştırılır.
  const before = (await db.query("select * from public.team_quotes where id=$1", [appQuote])).rows[0];
  const source = mergeSalesSnapshot((await state(db)).source, {
    customers: [],
    offers: [...delta.offers, { ...fixture.offers[0], id: "13", no: "T-2026-APP1", created_at: "2026-11-20 10:00:00" }],
    lines: [...delta.lines, { ...fixture.lines[0], id: "24", offer_no: "T-2026-APP1", created_at: "2026-11-20 10:00:00" }],
    resources: {},
  });
  const result = await apply(db, 1, source, prep(source));
  assert.deepEqual(result.number_collisions, ["T-2026-APP1"]);
  assert.deepEqual((await db.query("select * from public.team_quotes where id=$1", [appQuote])).rows[0], before);
  assert.match((await quoteBySource(db, "13")).no, /^T-2026-APP1 \[KOBI 13: /);
});

test("app-side changes to imported records block the next import instead of being overwritten", db, async t => {
  const db = await importedDb(t);
  const sent = await quoteBySource(db, "11");
  assert.equal(sent.status, "sent");

  // Aktarılan gönderilmiş teklif çevrimdışı düzenleme ile değiştirilemez.
  await assert.rejects(() => syncQuote(db, editor, "40000000-0000-4000-8000-000000000004", sent.id, sent.revision,
    { no: sent.no, currency: sent.currency, note: "düzenleme" }, newItems), { code: "PT409" });
  assert.deepEqual(await quoteBySource(db, "11"), sent);

  // Ekip teklifi kazanıldı olarak kapatırsa sonraki aktarım bu kararı ezmez, durur.
  await call(db, editor, "select public.team_transition_quote($1,$2,$3,'won','Sahada kapandı') as r",
    [workspace, sent.id, sent.revision]);
  const won = await quoteBySource(db, "11");
  assert.equal(won.status, "won");
  const offerChange = mergeSalesSnapshot((await state(db)).source,
    { customers: [], offers: [{ ...fixture.offers[0], note: "Kaynakta değişti" }], lines: [], resources: {} });
  await assert.rejects(() => apply(db, 1, offerChange, prep(offerChange)), /Offer changed in destination: 11/);
  assert.equal((await state(db)).revision, 1);
  assert.deepEqual(await quoteBySource(db, "11"), won);

  // Aynı kural aktarılan müşteri kartı için de geçerli.
  const contact = (await db.query("select * from public.team_contacts where kobidestek_legacy is not null")).rows[0];
  const saved = await call(db, editor, "select public.team_sync_contact($1,$2,$3,$4,$5) as id", [workspace,
    "40000000-0000-4000-8000-000000000005", contact.id, contact.revision,
    JSON.stringify({ name: contact.name, company: contact.company, email: contact.email, channel: contact.channel,
      note: contact.note, next_step_at: contact.next_step_at, next_step_note: contact.next_step_note, phone: "0212 000 00 00" })]);
  assert.equal(saved.id, contact.id);
  const customerChange = mergeSalesSnapshot((await state(db)).source,
    { customers: [{ ...fixture.customers[0], company: "Kaynakta değişen firma" }], offers: [], lines: [], resources: {} });
  await assert.rejects(() => apply(db, 1, customerChange, prep(customerChange)), /Contact changed in destination: 1/);
  const after = (await db.query("select company,phone from public.team_contacts where id=$1", [contact.id])).rows[0];
  assert.deepEqual(after, { company: contact.company, phone: "0212 000 00 00" });
});

test("reversing the offer stage keeps quotes the team created after the import", db, async t => {
  const db = await createKobidestekTestDb();
  t.after(() => db.close());
  await db.query("insert into auth.users (id) values ($1)", [editor]);
  await db.query("insert into public.workspace_members (workspace_id,user_id,role) values ($1,$2,'editor')", [workspace, editor]);
  const customerSource = { ...fixture, offers: [], lines: [] };
  await apply(db, 0, customerSource, prep(customerSource));
  const customers = await checkpoint(db);
  await apply(db, 1, fixture, prep(fixture));
  const sales = await checkpoint(db);
  await syncQuote(db, editor, "40000000-0000-4000-8000-000000000006", appQuote, null, newQuote, newItems);

  await reverseNewStage(db, customers, sales, "offer");
  const quotes = (await db.query("select id, kobidestek_legacy is not null as imported from public.team_quotes where workspace_id=$1 order by no",
    [workspace])).rows;
  // Önceden var olan TEST-019 ve ekibin yeni teklifi kalır; aktarılan iki teklif geri alınır.
  assert.deepEqual(quotes.map(q => q.imported), [false, false]);
  assert.ok(quotes.some(q => q.id === appQuote));
  assert.equal((await db.query("select count(*)::int as n from public.team_quote_items where quote_id=$1", [appQuote])).rows[0].n, 1);
  assert.equal((await call(db, owner, "select public.team_kobidestek_import_state($1) as r", [workspace])).r.revision, 1);
});
