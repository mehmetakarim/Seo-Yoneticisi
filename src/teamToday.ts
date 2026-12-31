import { invoke } from "@tauri-apps/api/core";
import { shallowRef } from "vue";
import { readCachedTeamCatalog, refreshTeamCatalog } from "./teamCatalog";
import { teamAccessIssue, teamClient, teamProject, teamReachable, teamSession, teamUser, teamWorkspace } from "./teamConnection";
import { teamContacts } from "./teamContacts";
import { teamGscMode, teamOutcomeInputs } from "./teamGsc";
import { loadGscReport } from "./teamGscReport";
import { storeKinds } from "./ideasoftInventory";
import { listTeamProductSeo } from "./teamProductSeo";
import { listTeamStorePages } from "./teamStorePages";
import { listSalesAbandoned, listSalesOrders, savedSales, type SalesAbandoned } from "./teamSales";
import { missingCosts, productFacts, productTasks, profitTable, type MissingCost, type ProductTask } from "./dashboard";
import { contentIdeas, type ContentIdea } from "./contentIdeas";
import { doneByActor, type TeamDone } from "./topics";
import { isTaskRole, shareCandidates, shareKey, teamProgress, type ShareState, type TeamProgress } from "./todayShare";
import type { Contact, ItemRef, OpportunityReport, QueueItem, StorePageDetail } from "./types";

type Kind = ItemRef["kind"];
type Action = "done" | "dismiss" | "snooze" | "restore";
type Decision = {
  id: string;
  kind: Kind;
  reference: string;
  revision: number;
  action: Action;
  until_day: string | null;
  occurred_at: string;
  analyzed_at: string | null;
};
type ContactForQueue = Pick<Contact, "revision" | "name" | "company" | "last_contact_at" | "next_step_at" | "next_step_note" | "archived"> & { id: string };
type TeamProduct = { sku: string; name: string; meta_done: boolean; details_done: boolean; pushed_at: string | null };
type StoreEvent = NonNullable<Awaited<ReturnType<typeof teamOutcomeInputs>>>["events"][number];
export type TeamTodayInputs = {
  focus_scope?: string;
  report: OpportunityReport | null;
  products: TeamProduct[];
  events: StoreEvent[];
  pages: Pick<StorePageDetail, "kind" | "slug" | "remote_id" | "status">[];
  contacts: ContactForQueue[];
  decisions: Decision[];
  abandoned: AbandonedForQueue[];
  costs: MissingCost[];
  product_tasks: ProductTask[];
  content_ideas: ContentIdea[];
};
/** Rust `SharedTodayAbandoned` ile birebir. */
type AbandonedForQueue = {
  reference: string; name: string; kind: "order" | "cart"; amount: number; first_item: string;
  item_count: number; age_days: number; phone: string; handled: boolean;
};
/** Bu kadar günden eski terk edilen kayıt artık aranacak iş sayılmaz. */
export const ABANDONED_TASK_DAYS = 14;

/** Görev olacak terk edilen kayıtlar: yeni, tutarı olan ve ulaşılabilecek (telefon ya da e-posta) olanlar. */
export function abandonedForQueue(rows: readonly SalesAbandoned[], now = Date.now()): AbandonedForQueue[] {
  return rows.flatMap((row) => {
    const stamp = Date.parse(row.remote_updated_at ?? row.started_at ?? "");
    const age = Number.isFinite(stamp) ? Math.floor((now - stamp) / 86_400_000) : NaN;
    if (!Number.isFinite(age) || age > ABANDONED_TASK_DAYS || !(row.amount && row.amount > 0)) return [];
    if (!row.customer_phone && !row.customer_email) return [];
    return [{
      reference: `${row.kind}:${row.session_id}`, name: row.customer_name || row.customer_email || row.customer_phone,
      kind: row.kind, amount: row.amount, first_item: row.items[0]?.name ?? "", item_count: row.items.length,
      age_days: Math.max(0, age), phone: row.customer_phone, handled: !!row.handled_at,
    }];
  });
}
// Satış verisinden çıkan işler: terk edilen kayıtlar, alış fiyatı eksik ürünler ve ürün işleri.
// Önbellekten kurulan ilk kuyrukta da hepsi görünsün diye cihazda saklı son sipariş listeleri
// kullanılır; eskiden ilk çizimde bu işler yoktu, yerlerini SEO işleri dolduruyor ve taze veri
// gelince liste baştan değişiyordu (kullanıcı: "ekran iki kere çalışıyor").
/** Bütün ürünlerin trafiği varsa o; eski raporda yalnızca tıklama oranı fırsatı olan ürünler. */
function trafficRows(source: SalesWorkSource) {
  const traffic = source.report?.product_traffic;
  if (!traffic?.length) return source.report?.opportunities ?? [];
  const names = new Map(source.products.map((product) => [product.sku, product.name]));
  return traffic.map((row) => ({ ...row, name: names.get(row.sku) ?? row.sku }));
}
type SalesWork = { abandoned: AbandonedForQueue[]; costs: MissingCost[]; product_tasks: ProductTask[]; content_ideas: ContentIdea[] };
type SalesWorkSource = {
  catalog: Awaited<ReturnType<typeof readCachedTeamCatalog>>; products: TeamProduct[]; report: OpportunityReport | null;
  pages: readonly Pick<StorePageDetail, "kind" | "name">[];
};
/** Açılacak sayfa fikirleri: rapordaki içerik açıkları, ilgili ürünlerin dönem kârıyla sıralanır. */
function ideasFor(orders: Awaited<ReturnType<typeof listSalesOrders>>, source: SalesWorkSource): ContentIdea[] {
  const report = source.report;
  const catalog = source.catalog?.products ?? [];
  if (!report?.content_gaps?.length && !report?.navigational?.length) return [];
  const days = report.days || 90;
  return contentIdeas({
    gaps: report.content_gaps ?? [], navigational: report.navigational ?? [], days, pages: source.pages,
    products: catalog.map(({ sku, name, facts }) => ({ sku, name, brand: facts.brand, category: facts.main_category || facts.category })),
    money: profitTable(orders, productFacts(catalog), catalog, [], false, days).rows,
  });
}
// Siparişler birkaç yüz satır olduğu için ağdan en çok on dakikada bir yeniden okunur.
const SALES_WORK_REFRESH = 10 * 60_000;
let lastSalesWork: { scope: string; orders: Awaited<ReturnType<typeof listSalesOrders>>; at: number } | undefined;
async function loadSalesWork(scope: string, cachedOnly: boolean, source: SalesWorkSource): Promise<SalesWork> {
  const build = (orders: Awaited<ReturnType<typeof listSalesOrders>>, abandoned: SalesAbandoned[]): SalesWork => ({
    abandoned: abandonedForQueue(abandoned),
    costs: missingCosts(orders, productFacts(source.catalog?.products ?? [])),
    product_tasks: productTasks(orders, source.products, trafficRows(source)),
    content_ideas: ideasFor(orders, source),
  });
  try {
    if (cachedOnly) {
      const saved = await savedSales();
      return build(lastSalesWork?.scope === scope ? lastSalesWork.orders : saved.orders, saved.abandoned);
    }
    const fresh = lastSalesWork?.scope === scope && Date.now() - lastSalesWork.at < SALES_WORK_REFRESH;
    const [orders, abandoned] = await Promise.all([fresh ? lastSalesWork!.orders : listSalesOrders(1000), listSalesAbandoned()]);
    if (!fresh) lastSalesWork = { scope, orders, at: Date.now() };
    return build(orders, abandoned);
  } catch {
    // Sipariş tabloları kurulmamış ya da bağlantı yok: kuyruk satış işleri olmadan kurulur.
    return { abandoned: [], costs: [], product_tasks: [], content_ideas: [] };
  }
}
type DecisionRequest = {
  target_workspace: string;
  operation_id: string;
  target_kind: Kind;
  target_reference: string;
  expected_revision: number | null;
  decision: Action;
  until_day: string | null;
  analysis_marker: string | null;
  acted_at: string;
  record_store_change: boolean;
  contact_revision: number | null;
};
type Pending = { id: string; contact: Decision; payload: DecisionRequest; conflict: string | null };
type Conflict = { id: string; kind: Kind; reference: string; reason: string };

export const teamTodayMode = teamGscMode;
export const teamTodayScope = () => teamWorkspace.value && teamUser.value && teamProject.value && !teamAccessIssue.value
  ? JSON.stringify([teamProject.value, teamUser.value, teamWorkspace.value, "today"]) : undefined;
export const todayLocalDay = (date = new Date()) =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
const cache = <T>(scope: string, request: object) => invoke<T>("team_cache", { scope, request });
const pending = (scope: string) => cache<Pending[]>(scope, { action: "pending" });
const keyOf = (kind: Kind, reference: string) => JSON.stringify([kind, reference]);
const transport = (status: number) => status === 0 || status === 429 || status >= 500;
const editable = (role?: string) => role === "owner" || role === "editor";
export const teamTodaySync = shallowRef<{ scope?: string; pending: number; conflicts: Conflict[]; canEdit: boolean }>({
  pending: 0, conflicts: [], canEdit: false,
});
const operations = new Map<string, Promise<unknown>>();
const flushes = new Map<string, Promise<boolean>>();

function current(scope: string) {
  if (scope !== teamTodayScope()) throw new Error("Çalışma alanı değişti.");
}

function serialize<T>(scope: string, run: () => Promise<T>) {
  const task = (operations.get(scope) ?? Promise.resolve()).catch(() => {}).then(run);
  operations.set(scope, task);
  void task.finally(() => { if (operations.get(scope) === task) operations.delete(scope); }).catch(() => {});
  return task;
}

function context(scope: string) {
  current(scope);
  const client = teamSession.value && (teamReachable.value ?? navigator.onLine) ? teamClient.value : null;
  return { client, workspace: teamWorkspace.value, user: teamUser.value };
}

async function readDecisions(scope: string, refresh = false) {
  return serialize(scope, async () => {
    const { client, workspace, user } = context(scope);
    let canEdit = (await cache<boolean | null>(scope, { action: "read", key: "can-edit" })) ?? false;
    if (refresh && client) {
      const member = await client.from("workspace_members").select("role").eq("workspace_id", workspace)
        .eq("user_id", user).maybeSingle().retry(false);
      current(scope);
      if (!member.error && member.data) {
        canEdit = editable(member.data.role);
        await cache(scope, { action: "write", key: "can-edit", data: canEdit });
        const rows: Decision[] = [];
        for (let offset = 0; ; offset += 200) {
          const page = await client.from("team_today_decisions")
            .select("kind,reference,revision,action,until_day,occurred_at,analyzed_at")
            .eq("workspace_id", workspace).order("kind").order("reference").range(offset, offset + 199).retry(false);
          current(scope);
          if (page.error) {
            if (transport(page.status)) break;
            throw new Error("Ortak iş kuyruğu Supabase’den okunamadı.");
          }
          rows.push(...page.data.map((row) => ({ ...row, id: keyOf(row.kind, row.reference) } as Decision)));
          if (page.data.length < 200) {
            await cache(scope, { action: "snapshot", contacts: rows });
            break;
          }
        }
      } else if (!transport(member.status)) {
        await cache(scope, { action: "write", key: "can-edit", data: false });
        throw new Error("Bu çalışma alanının iş kuyruğuna erişilemiyor.");
      }
    }
    return decisionOverlay(scope, canEdit);
  });
}

async function decisionOverlay(scope: string, canEdit?: boolean) {
  const [confirmed, waiting] = await Promise.all([
    cache<Decision[]>(scope, { action: "contacts" }),
    pending(scope),
  ]);
  current(scope);
  const latest = new Map(confirmed.map((row) => [row.id, row]));
  const conflicts = new Map<string, Conflict>();
  for (const op of waiting) {
    const row = op.contact;
    if (op.conflict) {
      conflicts.set(row.id, { id: row.id, kind: row.kind, reference: row.reference, reason: op.conflict });
    } else if (!conflicts.has(row.id)) {
      const server = latest.get(row.id);
      if (!server || server.revision < row.revision) latest.set(row.id, row);
    }
  }
  // Önbellekten kurulan ilk kuyrukta yetki bilinmiyorsa cihazda saklı son değer kullanılır;
  // yoksa ağ yanıtı gelene kadar "Yapıldı" düğmeleri hiç çıkmıyor, sonra birden beliriyordu.
  const allowed = canEdit ?? (teamTodaySync.value.scope === scope
    ? teamTodaySync.value.canEdit
    : (await cache<boolean | null>(scope, { action: "read", key: "can-edit" }).catch(() => null)) ?? false);
  current(scope);
  teamTodaySync.value = {
    scope, canEdit: allowed,
    pending: waiting.filter((op) => !conflicts.has(op.contact.id)).length,
    conflicts: [...conflicts.values()],
  };
  return [...latest.values()];
}

export async function loadTeamTodayInputs(scope: string, cachedOnly = false): Promise<TeamTodayInputs> {
  current(scope);
  const [report, catalog, seo, outcomes, contacts, pages, decisions] = await Promise.all([
    loadGscReport(cachedOnly), cachedOnly ? readCachedTeamCatalog() : refreshTeamCatalog(),
    listTeamProductSeo(cachedOnly), teamOutcomeInputs(cachedOnly),
    teamContacts.list("", false, "", "", cachedOnly),
    Promise.all(storeKinds.map((kind) => listTeamStorePages(kind, cachedOnly))),
    cachedOnly ? decisionOverlay(scope) : readDecisions(scope, true),
  ]);
  current(scope);
  const products: TeamProduct[] = (catalog?.products ?? []).map(({ sku, name }) => {
    const draft = seo.get(sku)?.draft;
    return {
      sku, name, meta_done: draft?.meta_status === "done", details_done: draft?.details_status === "done",
      pushed_at: typeof draft?.ideasoft_pushed_at === "string" ? draft.ideasoft_pushed_at : null,
    };
  });
  const sales = await loadSalesWork(scope, cachedOnly, { catalog, products, report, pages: pages.flat() });
  current(scope);
  return {
    focus_scope: scope,
    report,
    products,
    events: outcomes?.events ?? [],
    pages: pages.flat().map(({ kind, slug, remote_id, status }) => ({ kind, slug, remote_id, status })),
    contacts: contacts.flatMap(({ id, revision, name, company, last_contact_at, next_step_at, next_step_note, archived }) =>
      typeof id === "string" ? [{ id, revision, name, company, last_contact_at, next_step_at, next_step_note, archived }] : []),
    decisions,
    ...sales,
  };
}

export async function queueTodayDecision(
  scope: string, inputs: TeamTodayInputs, kind: Kind, reference: string, action: Action, untilDay: string | null = null,
  recordStoreChange = false,
) {
  return serialize(scope, async () => {
    const { workspace } = context(scope);
    if (!await cache<boolean>(scope, { action: "read", key: "can-edit" })) {
      throw new Error("İş kuyruğu düzenleme yetkisi bu cihazda doğrulanamadı.");
    }
    current(scope);
    const id = keyOf(kind, reference);
    const previous = inputs.decisions.find((row) => row.id === id);
    const actual = (await decisionOverlay(scope)).find((row) => row.id === id);
    if (teamTodaySync.value.conflicts.some((conflict) => conflict.id === id)) {
      throw new Error("Önce bu işin eşitleme çakışmasını çözün.");
    }
    if (actual?.revision !== previous?.revision) throw new Error("İş durumu değişti. Güncel kuyruktan yeniden deneyin.");
    if (actual?.action === action && actual.until_day === untilDay && action !== "done") return;
    if (action === "done" && actual?.action === "done" &&
        actual.analyzed_at === (inputs.report?.analyzed_at ?? "") &&
        todayLocalDay(new Date(/Z$|[+-]\d\d:\d\d$/.test(actual.occurred_at) ? actual.occurred_at : actual.occurred_at + "Z")) === todayLocalDay()) return;
    const contactRevision = kind === "contact" && action === "done"
      ? inputs.contacts.find((contact) => contact.id === reference)?.revision : null;
    if (kind === "contact" && action === "done" && contactRevision == null) {
      throw new Error("Kişinin ortak sürümünü görmek için Görevler ekranını yenileyin.");
    }
    const operationId = crypto.randomUUID();
    const actedAt = new Date().toISOString();
    const analysisMarker = action === "done" ? inputs.report?.analyzed_at ?? "" : null;
    const payload: DecisionRequest = {
      target_workspace: workspace, operation_id: operationId, target_kind: kind, target_reference: reference,
      expected_revision: actual?.revision ?? null, decision: action, until_day: untilDay,
      analysis_marker: analysisMarker, acted_at: actedAt, contact_revision: contactRevision ?? null,
      record_store_change: recordStoreChange,
    };
    const projected: Decision = {
      id, kind, reference, revision: (actual?.revision ?? 0) + 1, action, until_day: untilDay,
      analyzed_at: analysisMarker, occurred_at: actedAt.slice(0, -1),
    };
    await cache(scope, { action: "queue", id: operationId, contact: projected, payload });
    await decisionOverlay(scope);
  });
}

/**
 * Ekipte bugün tamamlanan işler, kişi bazında. Bağlantı yoksa ya da okunamazsa null döner;
 * çağıran eldeki sayımı korur. Adlar sohbet üye listesinden gelir, okunamazsa "Ekip üyesi" yazılır.
 */
export async function loadTeamDoneToday(scope: string): Promise<TeamDone[] | null> {
  const { client, workspace, user } = context(scope);
  if (!client) return null;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const [rows, members] = await Promise.all([
    client.from("team_today_decisions").select("actor,action,occurred_at").eq("workspace_id", workspace)
      .eq("action", "done").gte("occurred_at", start.toISOString()).limit(1000).retry(false),
    client.rpc("team_chat_members", { target_workspace: workspace }).retry(false),
  ]);
  if (scope !== teamTodayScope() || rows.error) return null;
  const names = new Map<string, string>();
  for (const row of Array.isArray(members.data) ? members.data : []) {
    if (typeof row?.user_id === "string" && typeof row.display_name === "string") names.set(row.user_id, row.display_name);
  }
  return doneByActor(rows.data, names, user, start.getTime());
}

const shareStore = (scope: string) => `today-share:${scope}`;

/** Son bilinen dağıtım; bağlantı yokken liste bununla kurulur. */
export function cachedShare(scope: string): ShareState | null {
  try {
    const state = JSON.parse(localStorage.getItem(shareStore(scope)) ?? "null") as ShareState | null;
    return state && typeof state.day === "string" && isTaskRole(state.role) && Number.isFinite(state.daily)
      && Array.isArray(state.mine) && Array.isArray(state.taken) ? state : null;
  } catch {
    return null;
  }
}

/**
 * Bu üyenin bugünkü payını alır: aday havuzu sunucuya gider, sunucu rolüne uyan ve kimseye
 * verilmemiş işleri günlük sayısı dolana kadar üyeye yazar ve günün dağıtımını döndürür.
 * Bağlantı yoksa, yetki yalnızca okumaysa ya da sunucu henüz güncellenmediyse son bilinen
 * dağıtım döner (yoksa null); çağıran listeyi yerelde tahmin eder.
 */
export async function claimTodayShare(scope: string, pool: readonly QueueItem[]): Promise<ShareState | null> {
  const { client, workspace, user } = context(scope);
  if (!client) return cachedShare(scope);
  const day = todayLocalDay();
  const result = await client.rpc("team_claim_today", {
    target_workspace: workspace, target_day: day, candidates: shareCandidates(pool),
  }).retry(false);
  if (scope !== teamTodayScope()) throw new Error("Çalışma alanı değişti.");
  const data = result.data as { task_role?: unknown; daily_tasks?: unknown; assignments?: unknown; reserved?: unknown; owned?: unknown } | null;
  if (result.error || !data || !isTaskRole(data.task_role) || !Array.isArray(data.assignments)) return cachedShare(scope);
  const mine: string[] = [];
  const taken: string[] = [];
  for (const row of data.assignments as { kind?: unknown; reference?: unknown; user_id?: unknown }[]) {
    if (typeof row?.kind !== "string" || typeof row.reference !== "string") continue;
    (row.user_id === user ? mine : taken).push(shareKey({ kind: row.kind, ref: row.reference } as QueueItem["reference"]));
  }
  // Teklif sahibine ayrılan müşteri işleri (Kanzo #560) henüz kimsede değil ama bu üyeye de
  // verilmez; "alınabilecek başka iş" sayısına girmesin diye başkasında sayılır.
  for (const row of (Array.isArray(data.reserved) ? data.reserved : []) as { kind?: unknown; reference?: unknown }[]) {
    if (typeof row?.kind !== "string" || typeof row.reference !== "string") continue;
    const key = shareKey({ kind: row.kind, ref: row.reference } as QueueItem["reference"]);
    if (!mine.includes(key) && !taken.includes(key)) taken.push(key);
  }
  const owned = ((Array.isArray(data.owned) ? data.owned : []) as { kind?: unknown; reference?: unknown }[])
    .flatMap((row) => typeof row?.kind === "string" && typeof row.reference === "string"
      ? [shareKey({ kind: row.kind, ref: row.reference } as QueueItem["reference"])] : []);
  const state: ShareState = { day, role: data.task_role, daily: Number(data.daily_tasks) || 0, mine, taken, owned };
  try { localStorage.setItem(shareStore(scope), JSON.stringify(state)); } catch { /* Saklanamazsa bağlantısız açılış listeyi tahmin eder. */ }
  return state;
}

/**
 * Ekip takibi: her üyenin rolü, günlük sayısı, bugün aldığı ve tamamladığı iş. Bağlantı yoksa
 * ya da okunamazsa null döner; çağıran eldeki tabloyu korur.
 */
export async function loadTeamProgress(scope: string): Promise<TeamProgress[] | null> {
  const { client, workspace, user } = context(scope);
  if (!client) return null;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const [members, rows] = await Promise.all([
    client.rpc("team_task_members", { target_workspace: workspace, target_day: todayLocalDay() }).retry(false),
    client.from("team_today_decisions").select("actor,action,occurred_at").eq("workspace_id", workspace)
      .eq("action", "done").gte("occurred_at", start.toISOString()).limit(1000).retry(false),
  ]);
  if (scope !== teamTodayScope() || members.error || rows.error || !Array.isArray(members.data)) return null;
  const done = new Map(doneByActor(rows.data, new Map(), user, start.getTime()).map((row) => [row.id, row.count]));
  return teamProgress(members.data.flatMap((row: Record<string, unknown>) => typeof row?.user_id === "string" && isTaskRole(row.task_role) ? [{
    id: row.user_id, name: typeof row.display_name === "string" ? row.display_name : "Ekip üyesi", role: row.task_role,
    daily: Number(row.daily_tasks) || 0, assigned: Number(row.assigned) || 0,
  }] : []), done, user);
}

export function refreshTodayDecisions(scope: string, fromServer = false) {
  return readDecisions(scope, fromServer);
}

export function flushTeamToday(): Promise<boolean> {
  const scope = teamTodayScope();
  if (!scope) return Promise.resolve(false);
  const running = flushes.get(scope);
  if (running) return running;
  const { client } = context(scope);
  if (!client) return Promise.resolve(false);
  const task = serialize(scope, async () => {
    let changed = false;
    const blocked = new Set<string>();
    for (const op of await pending(scope)) {
      if (scope !== teamTodayScope()) return changed;
      if (op.conflict) blocked.add(op.contact.id);
      if (blocked.has(op.contact.id)) continue;
      const result = await client.rpc("team_sync_today_decision", op.payload).retry(false);
      if (result.error) {
        if (transport(result.status) || result.error.code === "PGRST202" || result.status === 401) break;
        const reason = result.error.code === "PT409"
          ? "Bu iş veya kişi başka bir oturumda güncellendi."
          : "Supabase bu iş kararını kabul etmedi.";
        await cache(scope, { action: "conflict", id: op.id, reason });
        blocked.add(op.contact.id);
        changed = true;
      } else {
        const saved = { ...result.data, id: op.contact.id } as Decision;
        if (!saved.revision || saved.kind !== op.contact.kind || saved.reference !== op.contact.reference) break;
        const known = await cache<Decision | null>(scope, { action: "read", key: `contact:${saved.id}` });
        await cache(scope, { action: "acknowledge", id: op.id, contact: known && known.revision > saved.revision ? known : saved });
        changed = true;
      }
    }
    if (scope === teamTodayScope()) await decisionOverlay(scope);
    return changed;
  }).finally(() => { flushes.delete(scope); });
  flushes.set(scope, task);
  return task;
}

export async function acceptTodayConflict(scope: string, id: string) {
  await serialize(scope, async () => {
    current(scope);
    const rows = (await pending(scope)).filter((op) => op.contact.id === id);
    if (!rows.some((op) => op.conflict)) return;
    await cache(scope, { action: "discard", ids: rows.map((op) => op.id) });
    await decisionOverlay(scope);
  });
}
