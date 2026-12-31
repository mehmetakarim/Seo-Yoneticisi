import { loadRevisionDelta } from "./teamRevisionDelta";
import { invoke } from "@tauri-apps/api/core";
import { shallowRef } from "vue";
import { teamAccessIssue, teamClient, teamProject, teamReachable, teamSession, teamUser, teamWorkspace } from "./teamConnection";
import { teamContactProgress } from "./teamContacts";
import { sortQuotesByActivity } from "./quoteOrder";
import type { Quote, QuoteItem, QuoteSummary } from "./types";
import { canWriteWorkspace } from "./salesWorkspaceAccess";
import type { QuoteOwner } from "./quoteOwners";

const columns = "*,team_contacts(name),team_quote_items(id,sku,name,qty,unit_price,tax_rate,cost,sort),team_quote_versions(count)";
type QuoteRow = Omit<Quote, "contact_name" | "items" | "version_count"> & {
  updated_at: string;
  team_contacts: { name: string } | null;
  team_quote_items: (QuoteItem & { sort: number })[];
  team_quote_versions: { count: number }[];
};
export type TeamQuoteVersion = {
  version: number;
  at: string;
  snapshot_json: {
    quote: Pick<Quote, "no" | "currency" | "note" | "valid_until">;
    items: { name: string; qty: number | null; unit_price: number | null; tax_rate: number | null }[];
  };
};
export type TeamTrashedQuote = {
  id: string; no: string; status: string; currency: string; deleted_at: string; revision: number;
};
export type TeamQuoteConflict = {
  scope: string;
  operationIds: string[];
  local: Quote;
  remote: Quote | null;
  remoteState: "ready" | "offline" | "missing" | "unavailable";
};
export type TeamQuoteConflictArchive = { id: string; saved_at: string | null; local: Quote; remote: Quote | null };
export type TeamQuoteConflictField = "number" | "customer" | "pricing" | "validity" | "note" | "sales_context";
export type TeamQuoteConflictRetry = { quote: Quote; sync: "synced" | "pending" | "conflict" };
type QuoteLifecycleAction = "revise" | "trash" | "restore";
type QuoteTrashMarker = { quote_id: string; revision: number; trashed: boolean };

function currentScope() {
  return JSON.stringify([teamProject.value, teamUser.value, teamWorkspace.value, "quotes"]);
}

function context() {
  const workspace = teamWorkspace.value;
  if (!workspace || !teamProject.value || !teamUser.value) {
    throw new Error("Sistem → Ekip bölümünden bir çalışma alanı seçin.");
  }
  return {
    workspace,
    scope: currentScope(),
    client: teamSession.value && (teamReachable.value ?? navigator.onLine) ? teamClient.value : null,
  };
}

const cache = <T>(scope: string, request: object) => invoke<T>("team_cache", { scope, request });
export const teamQuotesOffline = shallowRef(false);
export const teamQuoteQueue = shallowRef({ pending: 0, conflicts: 0 });
export const teamQuoteConflicts = shallowRef<ReadonlySet<Quote["id"]>>(new Set());
export const teamQuoteCanEdit = shallowRef(false);
export const teamQuoteSaving = shallowRef(false);
/** Sahip atanabilecek üyeler. Sunucuda sahip alanı yoksa ya da henüz bilinmiyorsa null. */
export const teamQuoteOwners = shallowRef<QuoteOwner[] | null>(null);
type Context = ReturnType<typeof context>;
type Operation = { id: string; contact: Quote; payload: Record<string, unknown>; conflict: string | null };
const sameScope = (ctx: Context) => ctx.scope === currentScope() && (!ctx.client || ctx.client === teamClient.value);
const pending = (scope: string) => cache<Operation[]>(scope, { action: "pending" });
const trashCacheKey = "quote-trash-state";
let trashCacheWrite: Promise<unknown> = Promise.resolve();
let flushing: Promise<void> | undefined;

export function resetTeamQuoteIndicators() {
  teamQuotesOffline.value = false;
  teamQuoteQueue.value = { pending: 0, conflicts: 0 };
  teamQuoteConflicts.value = new Set();
  teamQuoteCanEdit.value = false;
  teamQuoteOwners.value = null;
}

const ownersCacheKey = "quote-owners";

/** Çevrimdışı açılışta sahip adları son bilinen listeden gelir. */
async function cachedOwners(ctx: Context) {
  const saved = await cache<QuoteOwner[] | null>(ctx.scope, { action: "read", key: ownersCacheKey }).catch(() => null);
  if (sameScope(ctx) && !teamQuoteOwners.value && Array.isArray(saved)) teamQuoteOwners.value = saved;
}

/**
 * Sahip alanı sunucuda var mı ve kimlere atanabilir. Geçiş uygulanmamış projede sütun
 * okunamaz (42703); o zaman sahip arayüzü hiç çizilmez.
 */
async function refreshOwners(ctx: Context) {
  const client = ctx.client;
  if (!client) return;
  const now = new Date();
  const day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
  const [probe, members] = await Promise.all([
    client.from("team_quotes").select("owner_id").eq("workspace_id", ctx.workspace).limit(1).retry(false),
    client.rpc("team_task_members", { target_workspace: ctx.workspace, target_day: day }).retry(false),
  ]);
  if (!sameScope(ctx)) return;
  let owners: QuoteOwner[] | null;
  if (probe.error?.code === "42703") owners = null;
  else if (probe.error || members.error || !Array.isArray(members.data)) return;
  else {
    owners = (members.data as { user_id?: unknown; display_name?: unknown }[]).flatMap((row) =>
      typeof row?.user_id === "string"
        ? [{ id: row.user_id, name: typeof row.display_name === "string" && row.display_name ? row.display_name : "Ekip üyesi" }]
        : []);
  }
  teamQuoteOwners.value = owners;
  await cache(ctx.scope, { action: "write", key: ownersCacheKey, data: owners }).catch(() => {});
}

function assertQuoteScope(ctx: Context) {
  if (!sameScope(ctx)) throw new Error("Çalışma alanı değişti. Teklifi yeniden açın.");
  if (teamAccessIssue.value) throw new Error("Bu çalışma alanının tekliflerine erişilemiyor.");
}

function quoteMembership(client: NonNullable<Context["client"]>, workspace: string, signal?: AbortSignal) {
  const query = client.from("workspace_members").select("role")
    .eq("workspace_id", workspace).eq("user_id", teamUser.value);
  if (signal) query.abortSignal(signal);
  return query.maybeSingle();
}

const canEditRole = canWriteWorkspace;

function unpackQuote({ team_contacts, team_quote_items, team_quote_versions, ...quote }: QuoteRow) {
  return {
    ...quote,
    contact_name: team_contacts?.name ?? "",
    items: team_quote_items.sort((a, b) => a.sort - b.sort || String(a.id).localeCompare(String(b.id))),
    version_count: team_quote_versions[0]?.count ?? 0,
  };
}

function assertConflictScope(ctx: Context, signal?: AbortSignal) {
  if (signal?.aborted || !sameScope(ctx)) {
    throw new DOMException("Teklif karşılaştırması iptal edildi.", "AbortError");
  }
  assertQuoteScope(ctx);
}

async function readConflictRemote(ctx: Context, id: string, signal?: AbortSignal):
    Promise<Pick<TeamQuoteConflict, "remote" | "remoteState">> {
  const offline = () => teamReachable.value === false;
  assertConflictScope(ctx, signal);
  if (!ctx.client || offline()) return { remote: null, remoteState: "offline" };
  const query = ctx.client.from("team_quotes").select(columns)
    .eq("workspace_id", ctx.workspace).eq("id", id);
  if (signal) query.abortSignal(signal);
  const result = await query.maybeSingle().retry(false);
  assertConflictScope(ctx, signal);
  if (offline()) return { remote: null, remoteState: "offline" };
  if (result.error) {
    if ([401, 403].includes(result.status) || result.error.code === "42501") {
      throw new Error("Ortak teklif için erişiminizi doğrulayın.");
    }
    return { remote: null, remoteState: "unavailable" };
  }
  if (!result.data) return { remote: null, remoteState: "missing" };
  const row = result.data as unknown as QuoteRow;
  if (row.id !== id || !Number.isSafeInteger(row.revision) || (row.revision ?? 0) < 1) {
    return { remote: null, remoteState: "unavailable" };
  }
  const [remote] = await invoke<Quote[]>("calculate_team_quotes", { quotes: [unpackQuote(row)] });
  assertConflictScope(ctx, signal);
  if (offline()) return { remote: null, remoteState: "offline" };
  if (!remote || remote.id !== id || remote.revision !== row.revision) {
    return { remote: null, remoteState: "unavailable" };
  }
  return { remote, remoteState: "ready" };
}

async function inspectConflict(id: string, signal?: AbortSignal): Promise<TeamQuoteConflict> {
  const ctx = context();
  assertConflictScope(ctx, signal);
  const operations = (await pending(ctx.scope)).filter((op) => op.contact.id === id);
  assertConflictScope(ctx, signal);
  if (!operations.some((op) => op.conflict)) throw new Error("Bu teklif için bekleyen çakışma kalmadı.");
  const local = operations[operations.length - 1].contact;
  return { scope: ctx.scope, operationIds: operations.map((op) => op.id), local, ...await readConflictRemote(ctx, id, signal) };
}

async function conflictHistory(id: string, signal?: AbortSignal): Promise<TeamQuoteConflictArchive[]> {
  const ctx = context();
  assertConflictScope(ctx, signal);
  const entries = await cache<TeamQuoteConflictArchive[]>(ctx.scope, { action: "quote_conflict_history", quote_id: id })
    .catch(() => { throw new Error("Saklanan teklif düzenlemeleri okunamadı."); });
  assertConflictScope(ctx, signal);
  return entries;
}

async function confirmReviewedQuote(review: TeamQuoteConflict, signal?: AbortSignal) {
  const ctx = context();
  const id = review.local.id;
  if (typeof id !== "string" || !review.remote || review.scope !== ctx.scope) {
    throw new Error("Teklif karşılaştırmasını yeniden açın.");
  }
  if (flushing) await flushing;
  const { remote, remoteState } = await readConflictRemote(ctx, id, signal);
  if (!remote || remote.revision !== review.remote.revision || remote.updated_at !== review.remote.updated_at) {
    const message = remoteState === "ready"
      ? "Ortak teklif inceleme sırasında değişti. Karşılaştırmayı yenileyin."
      : "Güncel ortak teklif doğrulanamadı. Karşılaştırmayı yenileyin.";
    throw new Error(message);
  }
  return { ctx, id, remote };
}

async function replaceConflictQueue(ctx: Context, id: string, review: TeamQuoteConflict, remote: Quote,
  signal?: AbortSignal, retry?: Pick<Operation, "id" | "contact" | "payload">) {
  assertConflictScope(ctx, signal);
  if (teamReachable.value === false) throw new Error("Güncel ortak teklif doğrulanamadı. Karşılaştırmayı yenileyin.");
  const common = { quote_id: id, expected_ids: review.operationIds, remote };
  // Older runtimes can adopt the shared draft, but must reject a retry rather than dequeue it.
  const request = retry ? { action: "reapply_quote_conflict", ...common, retry }
    : { action: "resolve_quote_conflict", ...common };
  const accepted = await cache<boolean>(ctx.scope, request).catch((cause: unknown) => {
    if (retry && String(cause).includes("unknown variant `reapply_quote_conflict`")) {
      throw new Error("Yerel alanları uygulamak için güncel masaüstü sürümü gerekiyor.");
    }
    throw cause;
  });
  if (!accepted) throw new Error("Yerel teklif inceleme sırasında değişti. Karşılaştırmayı yenileyin.");
}

async function acceptConflict(review: TeamQuoteConflict, signal?: AbortSignal): Promise<Quote> {
  const { ctx, id, remote } = await confirmReviewedQuote(review, signal);
  await replaceConflictQueue(ctx, id, review, remote, signal);
  const remaining = await pending(ctx.scope).catch(() => null);
  assertConflictScope(ctx, signal);
  if (remaining) reportQueue(remaining);
  return remote;
}

const pricingFields = (quote: Quote) => ({
  currency: quote.currency, fx_rate: quote.fx_rate, fx_date: quote.fx_date, items: quote.items,
});

function draftItems(items: QuoteItem[]) {
  return items.map(({ id, sku, name, qty, unit_price, tax_rate, cost }) => ({ id, sku, name, qty, unit_price, tax_rate, cost }));
}

export function quoteConflictFields(local: Quote, remote: Quote): TeamQuoteConflictField[] {
  const changed: TeamQuoteConflictField[] = [];
  const comparablePricing = (quote: Quote) => ({ ...pricingFields(quote), items: draftItems(quote.items) });
  if (local.no !== remote.no) changed.push("number");
  if (local.contact_id !== remote.contact_id) changed.push("customer");
  if (JSON.stringify(comparablePricing(local)) !== JSON.stringify(comparablePricing(remote))) changed.push("pricing");
  if (local.valid_until !== remote.valid_until) changed.push("validity");
  if (local.note !== remote.note) changed.push("note");
  if ((local.sales_context?.source ?? "") !== (remote.sales_context?.source ?? "")
    || (local.sales_context?.segment ?? "") !== (remote.sales_context?.segment ?? "")
    || (local.sales_context?.payment ?? "") !== (remote.sales_context?.payment ?? "")) changed.push("sales_context");
  return changed;
}

async function reapplyConflict(review: TeamQuoteConflict, fields: readonly TeamQuoteConflictField[],
  signal?: AbortSignal): Promise<TeamQuoteConflictRetry> {
  const { ctx, id, remote } = await confirmReviewedQuote(review, signal);
  if (remote.status !== "draft" || remote.revision == null) {
    throw new Error("Yerel alanları uygulamak için ortak teklifin taslak olması gerekiyor.");
  }
  const local = review.local;
  const changed = quoteConflictFields(local, remote);
  if (!fields.length || !fields.every((field) => changed.includes(field))) {
    throw new Error("Tekrar uygulanacak yerel alanları seçin.");
  }
  const draft = {
    ...remote,
    ...(fields.includes("number") ? { no: local.no } : {}),
    ...(fields.includes("customer") ? { contact_id: local.contact_id, contact_name: local.contact_name } : {}),
    ...(fields.includes("pricing") ? pricingFields(local) : {}),
    ...(fields.includes("validity") ? { valid_until: local.valid_until } : {}),
    ...(fields.includes("note") ? { note: local.note } : {}),
    ...(fields.includes("sales_context") ? { sales_context: local.sales_context } : {}),
  };
  validateDraft(draft);
  const retry = await quoteOperation(ctx, draft, remote.revision);
  assertConflictScope(ctx, signal);
  if (!ctx.client || teamReachable.value === false) {
    throw new Error("Güncel düzenleme yetkisi için Supabase bağlantısı gerekiyor.");
  }
  const membership = await quoteMembership(ctx.client, ctx.workspace, signal).retry(false);
  assertConflictScope(ctx, signal);
  if (membership.error || !canEditRole(membership.data?.role)) {
    throw new Error("Güncel teklif düzenleme yetkinizi doğrulayın ve karşılaştırmayı yenileyin.");
  }
  await replaceConflictQueue(ctx, id, review, remote, signal, retry);
  assertConflictScope(ctx, signal);
  // The selected fields are durable now. If delivery fails, the normal reconnect flow retries them.
  await flushTeamQuotes().catch(() => {});
  const remaining = await pending(ctx.scope).catch(() => null);
  assertConflictScope(ctx, signal);
  if (!remaining) return { quote: retry.contact, sync: "pending" };
  reportQueue(remaining);
  const operation = remaining.find((op) => op.id === retry.id);
  if (!operation) return { quote: retry.contact, sync: "synced" };
  return { quote: retry.contact, sync: operation.conflict ? "conflict" : "pending" };
}

async function overlay(ctx: Context, quotes: Quote[], offline: boolean, cachedOnly = false) {
  const operations = await pending(ctx.scope);
  const rows = new Map(quotes.map((quote) => [quote.id, quote]));
  const trashState = await cache<QuoteTrashMarker[] | null>(ctx.scope, { action: "read", key: trashCacheKey });
  const hidden = new Set((trashState ?? []).filter((marker) => marker.trashed
    && (rows.get(marker.quote_id)?.revision ?? 0) <= marker.revision).map(({ quote_id }) => quote_id));
  for (const quote of await cache<Quote[]>(ctx.scope, { action: "contacts" })) {
    const central = rows.get(quote.id);
    if ((offline || central) && (central?.revision ?? 0) < (quote.revision ?? 0)) rows.set(quote.id, quote);
  }
  for (const op of operations) rows.set(op.contact.id, op.contact);
  const conflicted = new Set(operations.filter((op) => op.conflict).map((op) => op.contact.id));
  for (const id of hidden) if (!conflicted.has(id)) rows.delete(id);
  const canEdit = await cache<boolean>(ctx.scope, { action: "read", key: "can-edit" });
  assertQuoteScope(ctx);
  if (!cachedOnly) teamQuotesOffline.value = offline;
  teamQuoteCanEdit.value = !!canEdit;
  reportQueue(operations);
  return sortQuotesByActivity([...rows.values()]);
}

function reportQueue(operations: Operation[]) {
  const conflicts = new Set(operations.filter((op) => op.conflict).map((op) => op.contact.id));
  teamQuoteConflicts.value = conflicts;
  teamQuoteQueue.value = {
    pending: operations.filter((op) => !conflicts.has(op.contact.id)).length,
    conflicts: conflicts.size,
  };
}

export function flushTeamQuotes(): Promise<void> {
  if (flushing) return flushing;
  const ctx = context();
  if (!ctx.client) return Promise.resolve();
  const client = ctx.client;
  flushing = (async () => {
    const operations = await pending(ctx.scope);
    const blocked = new Set(operations.filter((op) => op.conflict).map((op) => op.contact.id));
    for (const op of operations) {
      if (currentScope() !== ctx.scope) return;
      if (blocked.has(op.contact.id)) continue;
      const result = await client.rpc("team_sync_quote", op.payload);
      if (result.error) {
        if (result.error.code !== "40001"
          && (result.status === 0 || result.status >= 500 || result.status === 401 || result.status === 404)) return;
        // A locally created customer may still be waiting in the contact queue.
        if (result.error.code === "23503" && op.contact.contact_id
          && await teamContactProgress(op.contact.contact_id) === "pending") {
          blocked.add(op.contact.id);
          continue;
        }
        await cache(ctx.scope, { action: "conflict", id: op.id, reason: result.error.message });
        blocked.add(op.contact.id);
      } else {
        await cache(ctx.scope, { action: "acknowledge", id: op.id, contact: op.contact });
      }
    }
  })().finally(async () => {
    try {
      const operations = await pending(ctx.scope);
      if (ctx.scope === currentScope()) reportQueue(operations);
    } finally {
      flushing = undefined;
    }
  });
  return flushing;
}

async function list(cachedOnly = false): Promise<Quote[]> {
  const ctx = context();
  const { workspace, scope, client } = ctx;
  assertQuoteScope(ctx);
  if (!teamQuoteOwners.value) void cachedOwners(ctx);
  if (!cachedOnly && client) {
    void refreshOwners(ctx).catch(() => {});
    const trashMarkers = refreshTrashMarkers(ctx).catch(() => {});
    const saved = await cache<Quote[] | null>(scope, { action: "read", key: "quotes" });
    const readPayload = async (ids?: string[], offset = 0) => {
      const query = client.from("team_quotes").select(columns).eq("workspace_id", workspace);
      if (ids) query.in("id", ids);
      else query.order("id").range(offset, offset + 199);
      const result = await query.retry(false);
      assertQuoteScope(ctx);
      if (result.error && result.status !== 0 && result.status < 500) throw new Error(result.error.message);
      return result.data as unknown as QuoteRow[] | null;
    };
    let quotes: Quote[] | null;
    if (saved) {
      quotes = await loadRevisionDelta(saved, async (after, limit) => {
        const query = client.from("team_quotes").select("id,revision,team_contacts(name),team_quote_versions(count)").eq("workspace_id", workspace)
          .order("id").limit(limit).retry(false);
        if (after) query.gt("id", after);
        const result = await query;
        assertQuoteScope(ctx);
        if (result.error && result.status !== 0 && result.status < 500) throw new Error(result.error.message);
        return result.data?.map((row) => ({ ...row,
          contactName: (row.team_contacts as unknown as QuoteRow["team_contacts"])?.name ?? "",
          versionCount: row.team_quote_versions[0]?.count ?? 0,
        })) ?? null;
      }, async (ids) => {
        const rows = await readPayload(ids);
        return rows ? invoke<Quote[]>("calculate_team_quotes", { quotes: rows.map(unpackQuote) }) : null;
      }, (quote, head) => quote.contact_name === head.contactName && quote.version_count === head.versionCount);
    } else {
      const rows: QuoteRow[] = [];
      quotes = null;
      for (let offset = 0; ; offset += 200) {
        const page = await readPayload(undefined, offset);
        if (!page) break;
        rows.push(...page);
        if (page.length < 200) {
          quotes = await invoke<Quote[]>("calculate_team_quotes", { quotes: rows.map(unpackQuote) });
          break;
        }
      }
    }
    if (quotes) {
      assertQuoteScope(ctx);
      await cache(scope, { action: "write", key: "quotes", data: quotes });
      const membership = await quoteMembership(client, workspace);
      assertQuoteScope(ctx);
      if (!membership.error) {
        await cache(scope, { action: "write", key: "can-edit", data: canEditRole(membership.data?.role) });
      }
      await trashMarkers;
      return overlay(ctx, quotes, false);
    }
  }
  const quotes = await cache<Quote[] | null>(scope, { action: "read", key: "quotes" });
  return overlay(ctx, quotes ?? [], true, cachedOnly);
}

const historyDenied = "Bu çalışma alanının teklif geçmişine erişilemiyor. Ekip oturumunuzu kontrol edin.";

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function readVersion(value: unknown): TeamQuoteVersion {
  const row = record(value);
  const snapshot = record(row?.snapshot_json);
  const quote = record(snapshot?.quote);
  if (!row || typeof row.version !== "number" || !Number.isSafeInteger(row.version) || row.version < 1
    || typeof row.at !== "string" || !Number.isFinite(Date.parse(row.at)) || !quote || !Array.isArray(snapshot?.items)) {
    throw new Error("Teklif geçmişindeki bir kayıt okunamadı.");
  }
  const text = (value: unknown) => typeof value === "string" ? value : "";
  const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : null;
  return {
    version: row.version,
    at: row.at,
    snapshot_json: {
      quote: { no: text(quote.no), currency: text(quote.currency), note: text(quote.note), valid_until: text(quote.valid_until) || null },
      items: snapshot.items.map((entry) => {
        const item = record(entry);
        if (!item) throw new Error("Teklif geçmişindeki bir kalem okunamadı.");
        return { name: text(item.name), qty: number(item.qty), unit_price: number(item.unit_price), tax_rate: number(item.tax_rate) };
      }),
    },
  };
}

async function history(id: string, signal?: AbortSignal, cachedOnly = false): Promise<{ versions: TeamQuoteVersion[]; cached: boolean }> {
  const ctx = context();
  const checkScope = () => {
    if (signal?.aborted || !sameScope(ctx)) {
      throw new DOMException("Teklif geçmişi isteği iptal edildi.", "AbortError");
    }
    if (teamAccessIssue.value) throw new Error(historyDenied);
  };
  checkScope();
  const key = `history:${id}`;
  if (!cachedOnly && ctx.client) {
    const pageSize = 50;
    const versions: TeamQuoteVersion[] = [];
    let previousVersion = Infinity;
    for (;;) {
      const query = ctx.client.from("team_quote_versions").select("version,at,snapshot_json")
        .eq("workspace_id", ctx.workspace).eq("quote_id", id)
        .order("version", { ascending: false }).limit(pageSize).retry(false);
      if (Number.isFinite(previousVersion)) query.lt("version", previousVersion);
      if (signal) query.abortSignal(signal);
      const result = await query;
      checkScope();
      if (result.error) {
        if ([401, 403].includes(result.status) || result.error.code === "42501") throw new Error(historyDenied);
        if (result.status === 0 || result.status >= 500) break;
        throw new Error("Teklif geçmişi Supabase’den okunamadı. Tekrar deneyin.");
      }
      if (!Array.isArray(result.data)) throw new Error("Teklif geçmişi okunamadı.");
      for (const row of result.data) {
        const version = readVersion(row);
        if (version.version >= previousVersion) throw new Error("Teklif geçmişi sıralaması doğrulanamadı.");
        versions.push(version);
        previousVersion = version.version;
      }
      if (result.data.length < pageSize) {
        // A local cache failure must not hide a complete, authorized server response.
        await cache(ctx.scope, { action: "write", key, data: versions }).catch(() => {});
        checkScope();
        return { versions, cached: false };
      }
    }
  }

  const cached = await cache<TeamQuoteVersion[] | null>(ctx.scope, { action: "read", key })
    .catch(() => { throw new Error("Teklif geçmişinin bu cihazdaki kopyası okunamadı."); });
  checkScope();
  if (!Array.isArray(cached)) throw new Error("Teklif geçmişi bu cihaza henüz indirilmedi. Bağlantı geldiğinde yeniden deneyin.");
  return { versions: cached, cached: true };
}

function lifecycleError(error: { code?: string }, status: number) {
  if (error.code === "PGRST202") return new Error("Teklif düzenleme ve çöp kutusu için Supabase güncellemesi gerekiyor.");
  if (error.code === "PT409" || error.code === "40001") return new Error("Teklif değişmiş. Listeyi yenileyip tekrar deneyin.");
  if (error.code === "42501" || status === 401 || status === 403) return new Error("Bu teklif işlemi için çalışma alanında düzenleme yetkisi gerekiyor.");
  if (status === 0 || status >= 500) return new Error("Supabase bağlantısını kontrol edip teklif listesini yenileyin.");
  return new Error("Teklif işlemi tamamlanamadı. Listeyi yenileyip tekrar deneyin.");
}

async function trashedQuotes(cachedOnly = false): Promise<TeamTrashedQuote[]> {
  const ctx = context();
  assertQuoteScope(ctx);
  const key = "trash-details";
  const saved = await cache<TeamTrashedQuote[] | null>(ctx.scope, { action: "read", key });
  assertQuoteScope(ctx);
  if (cachedOnly) return saved ?? [];
  if (!ctx.client) {
    if (!saved) throw new Error("Silinen teklifler bu cihaza henüz indirilmedi.");
    return saved;
  }

  const markers = saved ? await refreshTrashMarkers(ctx) : null;
  assertQuoteScope(ctx);
  const active = markers?.filter((marker) => marker.trashed);
  const previous = new Map(saved?.map((quote) => [quote.id, quote]));
  const changed = active?.filter((marker) => previous.get(marker.quote_id)?.revision !== marker.revision);
  const rows = active?.flatMap((marker) => {
    const quote = previous.get(marker.quote_id);
    return quote?.revision === marker.revision ? [quote] : [];
  }) ?? [];
  const pageSize = 100;
  const read = async (offset: number, ids?: string[]) => {
    const query = ctx.client!.rpc("team_quote_trash", { target_workspace: ctx.workspace })
      .order("deleted_at", { ascending: false }).order("id").range(offset, offset + pageSize - 1).retry(false);
    if (ids) query.in("id", ids);
    const result = await query;
    assertQuoteScope(ctx);
    if (result.error) throw lifecycleError(result.error, result.status);
    if (!Array.isArray(result.data)) throw new Error("Çöp kutusu okunamadı. Tekrar deneyin.");
    return result.data as TeamTrashedQuote[];
  };
  if (changed) {
    for (let offset = 0; offset < changed.length; offset += pageSize) {
      rows.push(...await read(0, changed.slice(offset, offset + pageSize).map(({ quote_id }) => quote_id)));
    }
  } else {
    for (let offset = 0; ; offset += pageSize) {
      const page = await read(offset);
      rows.push(...page);
      if (page.length < pageSize) break;
    }
  }
  rows.sort((a, b) => b.deleted_at.localeCompare(a.deleted_at) || a.id.localeCompare(b.id));
  assertQuoteScope(ctx);
  await cache(ctx.scope, { action: "write", key, data: rows });
  return rows;
}

function rememberTrashState(scope: string, markers: QuoteTrashMarker[]): Promise<boolean> {
  const write = trashCacheWrite.catch(() => {}).then(async () => {
    const entries = await cache<QuoteTrashMarker[] | null>(scope, { action: "read", key: trashCacheKey }) ?? [];
    const current = new Map(entries.map((entry) => [entry.quote_id, entry]));
    let changed = false;
    for (const marker of markers) {
      if ((current.get(marker.quote_id)?.revision ?? 0) >= marker.revision) continue;
      current.set(marker.quote_id, marker);
      changed = true;
    }
    if (changed) await cache(scope, { action: "write", key: trashCacheKey, data: [...current.values()] });
    return changed;
  });
  trashCacheWrite = write;
  return write;
}

function readTrashMarker(value: unknown): QuoteTrashMarker | null {
  const row = record(value);
  if (!row || typeof row.quote_id !== "string" || typeof row.revision !== "number"
    || !Number.isSafeInteger(row.revision) || row.revision < 1 || typeof row.trashed !== "boolean") return null;
  return { quote_id: row.quote_id, revision: row.revision, trashed: row.trashed };
}

async function refreshTrashMarkers(ctx: Context) {
  if (!ctx.client) return null;
  const markersFound: QuoteTrashMarker[] = [];
  const pageSize = 200;
  let previousId = "";
  for (;;) {
    const query = ctx.client.from("team_quote_trash_state").select("quote_id,revision,trashed")
      .eq("workspace_id", ctx.workspace).order("quote_id").limit(pageSize).retry(false);
    if (previousId) query.gt("quote_id", previousId);
    const result = await query;
    if (!sameScope(ctx) || teamAccessIssue.value) return null;
    // An older backend can lack the visibility table while regular quote reads still work.
    if (result.error || !Array.isArray(result.data)) return null;
    const markers = result.data.map(readTrashMarker);
    if (markers.some((marker) => !marker)) return null;
    const page = markers.filter((marker): marker is QuoteTrashMarker => marker !== null);
    if (page.length) await rememberTrashState(ctx.scope, page);
    markersFound.push(...page);
    if (page.length < pageSize) return markersFound;
    const lastId = page[page.length - 1].quote_id;
    if (lastId <= previousId) return null;
    previousId = lastId;
  }
}

async function observeTrash(value: unknown): Promise<QuoteTrashMarker | null> {
  const row = record(value);
  const marker = readTrashMarker(row);
  if (!row || !teamProject.value || !teamUser.value || !teamWorkspace.value || teamAccessIssue.value
    || row.workspace_id !== teamWorkspace.value || !marker) return null;
  const scope = currentScope();
  const accepted = await rememberTrashState(scope, [marker]).catch(() => true);
  return accepted && currentScope() === scope && !teamAccessIssue.value ? marker : null;
}

async function updateLifecycle(quote: Pick<Quote, "id" | "revision">, action: QuoteLifecycleAction) {
  const ctx = context();
  if (!ctx.client) throw new Error("Teklif işlemi için Supabase bağlantısı gerekiyor.");
  if (typeof quote.id !== "string" || quote.revision == null) throw new Error("Güncel teklifi listeden yeniden açın.");
  assertQuoteScope(ctx);
  await flushTeamQuotes();
  const operations = await pending(ctx.scope);
  assertQuoteScope(ctx);
  if (operations.some((op) => op.contact.id === quote.id)) {
    throw new Error("İşleme devam etmeden önce bu teklifin bekleyen değişikliklerini eşitleyin.");
  }
  const result = await ctx.client.rpc("team_quote_lifecycle", {
    target_workspace: ctx.workspace, target_quote: quote.id, expected_revision: quote.revision, action,
  }).retry(false);
  assertQuoteScope(ctx);
  if (result.error) throw lifecycleError(result.error, result.status);
  if (result.data !== quote.revision + 1) throw new Error("Teklif işlemi doğrulanamadı. Listeyi yenileyin.");
  if (action !== "revise") {
    await rememberTrashState(ctx.scope, [{ quote_id: quote.id, revision: result.data, trashed: action === "trash" }])
      .catch(() => {});
  }
}

export function summarizeTeamQuotes(quotes: Quote[]): QuoteSummary {
  const totals = new Map<string, number>();
  const reasons = new Map<string, number>();
  for (const quote of quotes) {
    if (quote.status === "won") totals.set(quote.currency, (totals.get(quote.currency) ?? 0) + quote.grand_total);
    if (quote.status === "lost" && quote.close_reason) {
      reasons.set(quote.close_reason, (reasons.get(quote.close_reason) ?? 0) + 1);
    }
  }
  return {
    open_count: quotes.filter((q) => q.status === "sent").length,
    won_count: quotes.filter((q) => q.status === "won").length,
    lost_count: quotes.filter((q) => q.status === "lost").length,
    won_totals: [...totals].sort(([a], [b]) => a.localeCompare(b)),
    lost_reasons: [...reasons].sort(([a, n], [b, m]) => m - n || a.localeCompare(b, "tr")),
  };
}

export const teamQuotes = {
  list,
  history,
  conflictHistory,
  inspectConflict,
  acceptConflict,
  reapplyConflict,
  trash: trashedQuotes,
  observeTrash,
  revise: (quote: Quote) => updateLifecycle(quote, "revise"),
  remove: (quote: Quote) => updateLifecycle(quote, "trash"),
  restore: (quote: TeamTrashedQuote) => updateLifecycle(quote, "restore"),
  async get(id: string) {
    const quote = (await list(true)).find((item) => item.id === id)
      ?? (await list()).find((item) => item.id === id);
    if (!quote) throw new Error("Teklif bu çalışma alanında bulunamadı.");
    return quote;
  },
  async save(quote: Quote, expectedRevision: number | null, background = false) {
    if (teamQuoteSaving.value) throw new Error("Teklif için devam eden kaydın tamamlanmasını bekleyin.");
    teamQuoteSaving.value = true;
    try {
      return await queueQuote(quote, expectedRevision, background);
    } finally {
      teamQuoteSaving.value = false;
    }
  },
  async transition(quote: Quote, status: string, reason: string) {
    const ctx = context();
    await flushTeamQuotes();
    if (!ctx.client || (await pending(ctx.scope)).some((op) => op.contact.id === quote.id)) {
      throw new Error("Durumu değiştirmek için teklifin Supabase ile eşitlenmesi gerekiyor.");
    }
    const result = await ctx.client.rpc("team_transition_quote", {
      target_workspace: ctx.workspace, target_quote: quote.id, expected_revision: quote.revision,
      next_status: status, reason,
    });
    if (result.error) throw new Error(result.error.message);
  },
  /** Sahibi değiştirir; null sahipsiz bırakır. Sunucu revizyonu artırır, liste yeniden okunur. */
  async setOwner(quote: Quote, owner: string | null) {
    const ctx = context();
    await flushTeamQuotes();
    if (!ctx.client || (await pending(ctx.scope)).some((op) => op.contact.id === quote.id)) {
      throw new Error("Sahibi değiştirmek için teklifin Supabase ile eşitlenmesi gerekiyor.");
    }
    const result = await ctx.client.rpc("team_set_quote_owner", {
      target_workspace: ctx.workspace, target_quote: quote.id, next_owner: owner,
    }).retry(false);
    if (!result.error) return;
    if (result.error.code === "PGRST202") throw new Error("Teklif sahibi bu Supabase projesinde henüz kurulmadı.");
    if (result.error.code === "42501") throw new Error("Teklif sahibini değiştirmek için düzenleme yetkisi gerekiyor.");
    if (result.error.code === "22023") throw new Error("Seçilen kişi artık bu çalışma alanında değil. Listeyi yenileyin.");
    if (result.error.code === "P0002") throw new Error("Teklif bulunamadı. Listeyi yenileyin.");
    throw new Error("Teklif sahibi değiştirilemedi. Bağlantıyı kontrol edip tekrar deneyin.");
  },
  /**
   * Birçok teklifin sahibini değiştirir. Eşitlenmeyi bekleyen yerel değişikliği olan teklif
   * atlanır: revizyonu artarsa bekleyen kayıt çakışırdı. Yarıda kesilirse o ana dek atananlar
   * kalır; dönen değer gerçekten değişen ve atlanan teklif sayısıdır.
   */
  async setOwners(ids: readonly string[], owner: string | null, progress?: (done: number) => void) {
    const ctx = context();
    await flushTeamQuotes();
    const client = ctx.client;
    if (!client) throw new Error("Toplu atama için internet bağlantısı gerekiyor.");
    const waiting = new Set((await pending(ctx.scope)).map((op) => op.contact.id));
    const targets = ids.filter((id) => !waiting.has(id));
    let changed = 0;
    for (let offset = 0; offset < targets.length; offset += 200) {
      assertQuoteScope(ctx);
      const result = await client.rpc("team_set_quotes_owner", {
        target_workspace: ctx.workspace, target_quotes: targets.slice(offset, offset + 200), next_owner: owner,
      }).retry(false);
      if (result.error) {
        const done = changed ? ` ${changed.toLocaleString("tr-TR")} teklif atandı, kalanı için yeniden deneyin.` : "";
        if (result.error.code === "PGRST202") throw new Error("Toplu atama bu Supabase projesinde henüz kurulmadı.");
        if (result.error.code === "42501") throw new Error("Teklif sahibini değiştirmek için düzenleme yetkisi gerekiyor.");
        if (result.error.code === "22023") throw new Error("Seçilen kişi artık bu çalışma alanında değil. Listeyi yenileyin.");
        throw new Error(`Toplu atama tamamlanamadı.${done || " Bağlantıyı kontrol edip tekrar deneyin."}`);
      }
      changed += Number(result.data) || 0;
      progress?.(Math.min(offset + 200, targets.length));
    }
    return { changed, skipped: ids.length - targets.length };
  },
};

function validateDraft(quote: Quote) {
  if (typeof quote.id !== "string" || typeof quote.contact_id === "number" || quote.status !== "draft") {
    throw new Error("Yalnızca çalışma alanındaki taslak teklifler düzenlenebilir.");
  }
  if (quote.items.length > 500 || quote.items.some((item) =>
    !item.name.trim() || !Number.isFinite(item.qty) || item.qty <= 0
    || !Number.isFinite(item.unit_price) || item.unit_price < 0
    || !Number.isFinite(item.tax_rate) || item.tax_rate < 0 || item.tax_rate > 100,
  )) throw new Error("Teklif kalemlerini kontrol edin. Adet pozitif, fiyat sıfır veya üstü ve KDV %0–100 olmalı. En fazla 500 kalem eklenebilir.");
}

async function quoteOperation(ctx: Context, quote: Quote, expectedRevision: number | null) {
  const id = crypto.randomUUID();
  const [saved] = await invoke<Quote[]>("calculate_team_quotes", {
    // Sunucu yeni taslağı açan kişiye yazar; yerel kopya revizyon değişene dek yenilenmediği
    // için aynı sahibi burada da taşımalı.
    quotes: [{ ...quote, ...(expectedRevision === null && teamQuoteOwners.value ? { owner_id: teamUser.value } : {}),
      updated_at: new Date().toISOString(), revision: (expectedRevision ?? 0) + 1 }],
  });
  const { no, contact_id, currency, fx_rate, fx_date, valid_until, note } = saved;
  return {
    id, contact: saved, payload: {
      target_workspace: ctx.workspace, operation_id: id, target_quote: saved.id,
      expected_revision: expectedRevision, fields: { no, contact_id, currency, fx_rate, fx_date, valid_until, note,
        ...(saved.sales_context === undefined ? {} : { sales_context: saved.sales_context }) },
      items: draftItems(saved.items),
    },
  };
}

async function queueQuote(quote: Quote, expectedRevision: number | null, background: boolean) {
  const ctx = context();
  validateDraft(quote);
  if (!(await cache<boolean>(ctx.scope, { action: "read", key: "can-edit" }))) {
    throw new Error("Teklif düzenleme yetkinizi bağlantı varken doğrulayın.");
  }
  const prior = (await pending(ctx.scope)).filter((op) => op.contact.id === quote.id);
  const previous = prior[prior.length - 1];
  if (prior.some((op) => op.conflict) || (previous && previous.contact.revision !== expectedRevision)) {
    throw new Error("Teklifin daha yeni bir yerel sürümü var. Teklifi yeniden açın.");
  }
  const operation = await quoteOperation(ctx, quote, expectedRevision);
  await cache(ctx.scope, { action: "queue", ...operation });
  if (ctx.scope === currentScope()) {
    const flush = flushTeamQuotes();
    if (background) void flush.catch(console.warn);
    else await flush;
  }
  return operation.contact;
}
