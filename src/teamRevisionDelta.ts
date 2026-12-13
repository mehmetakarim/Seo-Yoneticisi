type Revision = { id: string; revision: number };
const pageSize = 200;
const payloadSize = 50;

/** Read a complete, lightweight revision index before reconciling deletes or downloading payloads. */
export async function loadRevisionDelta<T extends { id: string | number; revision?: number | null }, H extends Revision>(
  saved: readonly T[],
  index: (after: string, limit: number) => Promise<H[] | null>,
  payload: (ids: string[]) => Promise<T[] | null>,
  sameRelatedData: (row: T, head: H) => boolean = () => true,
): Promise<T[] | null> {
  const revisions: H[] = [];
  let after = "";
  for (;;) {
    const page = await index(after, pageSize);
    if (!page || page.some(({ id, revision }) => typeof id !== "string" || !Number.isSafeInteger(revision))) return null;
    revisions.push(...page);
    if (page.length < pageSize) break;
    const next = page[page.length - 1].id;
    if (next <= after) return null;
    after = next;
  }
  const existing = new Map(saved.map((row) => [String(row.id), row]));
  const changes = revisions.filter((head) => {
    const row = existing.get(head.id);
    return !row || row.revision !== head.revision || !sameRelatedData(row, head);
  });
  for (let offset = 0; offset < changes.length; offset += payloadSize) {
    const batch = changes.slice(offset, offset + payloadSize);
    const rows = await payload(batch.map(({ id }) => id));
    if (!rows) return null;
    const fetched = new Map(rows.map((row) => [String(row.id), row]));
    for (const { id, revision } of batch) {
      const row = fetched.get(id);
      // A write or deletion raced the index. Keep the previous cache and retry on the next pass.
      if (!row || (row.revision ?? -1) < revision) return null;
      existing.set(id, row);
    }
  }
  return revisions.map(({ id }) => existing.get(id)!);
}
