// The one Durable Object (named "library") that keeps every shared pack and star in its SQLite
// storage. Cloudflare runs one request at a time through it, and each request's SQL below runs
// with no await in between, so every check-and-write is atomic (and committed together).
import type { DurableObjectNamespaceLike, SqlStateLike, SqlStorageLike, SqlValue } from './env';
import { LIBRARY, searchText, type LibraryGame, type ListQuery, type PublishPack } from './library';
import { readCover, type CoverSpec } from '../../src/lib/coverShape';
import { sketchOf } from '../../src/lib/packSketch';
import { toBase64url } from './crypto';
import { pruneWindows, takeWindow, untilTomorrow, utcDay } from './limits';

export type LibraryOp =
  /** `owner` is the publishing pass's session label (pass.ts). */
  | { op: 'publish'; owner: string; pack: PublishPack }
  /** `viewer`, when the request had a valid pass, marks the packs it starred. */
  /** `from` is the asker's address label (address.ts): a search (`query.q`) counts against it. */
  | { op: 'list'; query: ListQuery; viewer?: string; from?: string }
  | { op: 'catalog'; game: LibraryGame }
  | { op: 'get'; id: string; viewer?: string }
  | { op: 'star'; id: string; who: string; on: boolean }
  /** One page of the export, after `after` (a cursor from the page before). */
  | { op: 'export'; after: ExportCursor | null }
  | DumpOp
  | { op: 'hide'; id: string; hidden: boolean };

/** A pack as listed: no items, no owner. */
export interface PackSummary {
  id: string;
  game: LibraryGame;
  name: string;
  blurb: string;
  count: number;
  stars: number;
  /** Milliseconds since 1970. */
  created: number;
  updated: number;
  starred?: boolean;
  /** Only for packs shared with one. */
  username?: string;
  /** Only for packs shared with one. */
  cover?: CoverSpec;
}

/** A pack in the catalog: with its `sketch` (src/lib/packSketch.ts), so a phone can tell near-copies without the items. */
export type CatalogPack = PackSummary & { sketch?: string };

export interface FullPack extends PackSummary {
  items: unknown[];
  extra: Record<string, unknown>;
}

/** Where an export page ends: packs are exported by creation time, then id, which never change. */
export interface ExportCursor { created: number; id: string }

export type DumpOp =
  | { op: 'dump'; table: 'packs'; after: ExportCursor | null }
  | { op: 'dump'; table: 'stars'; after: { packId: string; who: string } | null };

export const DUMP_PAGE = { packs: 50, stars: 200 } as const;

/** Packs per export page: each holds at most 64 KB of items, so a page stays near 1 MB at most. */
export const EXPORT_PAGE = 16;

export type LibraryReply =
  | { ok: true; id: string; created: boolean }
  | { ok: true; packs: PackSummary[]; more: boolean }
  | { ok: true; packs: CatalogPack[]; more: boolean }
  | { ok: true; pack: FullPack }
  | { ok: true; stars: number; starred: boolean }
  | { ok: true; game: LibraryGame }
  | { ok: true }
  | { ok: false; status: 404 }
  | LibraryLimit;

/** A refusal for a limit: `what` was refused, `scope` whose allowance ran out (a pass, an address or everyone). */
export interface LibraryLimit {
  ok: false;
  status: 429;
  scope: 'phone' | 'address' | 'everyone';
  retryAfter: number;
  what: 'publish' | 'star' | 'search';
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS packs (
    id TEXT PRIMARY KEY, game TEXT NOT NULL, name TEXT NOT NULL, blurb TEXT NOT NULL,
    count INTEGER NOT NULL, items TEXT NOT NULL, extra TEXT NOT NULL DEFAULT '{}', search TEXT NOT NULL,
    created INTEGER NOT NULL, updated INTEGER NOT NULL, stars INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0, owner TEXT NOT NULL, local_id TEXT NOT NULL)`,
  'CREATE UNIQUE INDEX IF NOT EXISTS packs_by_owner ON packs (owner, game, local_id)',
  // The list orders end in id, so the index must too, or SQLite sorts every page in a temporary B-tree.
  'CREATE INDEX IF NOT EXISTS packs_by_stars_id ON packs (game, hidden, stars DESC, updated DESC, id)',
  'CREATE INDEX IF NOT EXISTS packs_by_new_id ON packs (game, hidden, updated DESC, id)',
  // Their forerunners without id, dropped once the replacements exist.
  'DROP INDEX IF EXISTS packs_by_stars',
  'DROP INDEX IF EXISTS packs_by_new',
  'CREATE INDEX IF NOT EXISTS packs_by_export ON packs (hidden, created, id)',
  'CREATE INDEX IF NOT EXISTS packs_by_dump ON packs (created, id)',
  'CREATE TABLE IF NOT EXISTS stars (pack_id TEXT NOT NULL, who TEXT NOT NULL, PRIMARY KEY (pack_id, who)) WITHOUT ROWID',
  /** Publishes counted per UTC day: by pass label, and '*' for everyone. */
  'CREATE TABLE IF NOT EXISTS publishes (day TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, who)) WITHOUT ROWID',
  /**
   * Other uses counted per UTC day, by `kind`: 'star' (star changes, by pass label and '*' for
   * everyone) and 'search' (everyone's searches, '*' only, written every `searchFlushEvery`).
   */
  'CREATE TABLE IF NOT EXISTS quotas (day TEXT NOT NULL, kind TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, kind, who)) WITHOUT ROWID',
];

/**
 * Columns added to `packs` after it was first deployed, each added once when missing. NULL in
 * packs from before (an old app's packs too): those have no username or cover. A sketch is worked
 * out for them once, as the column is added (`addSketches`).
 */
const ADDED_COLUMNS = [{ name: 'username', type: 'TEXT' }, { name: 'cover', type: 'TEXT' }, { name: 'sketch', type: 'TEXT' }];

/** True when `packs` has the column (`PRAGMA table_info`, which Durable Object SQLite allows). */
function hasColumn(sql: SqlStorageLike, name: string): boolean {
  return sql.exec('PRAGMA table_info(packs)').toArray().some((c) => c.name === name);
}

const SUMMARY = 'id, game, name, blurb, count, stars, created, updated, username, cover';

/** The fixed queries, exported so tests can check their plans use an index and never a temporary sort. */
export const SQL = {
  /** The first export page: `?` is the row limit. */
  exportFirst: `SELECT ${SUMMARY}, items, extra FROM packs WHERE hidden = 0 ORDER BY created, id LIMIT ?`,
  /** A later export page, after the cursor's (created, id): `?, ?, ?` are created, id and the row limit. */
  exportAfter: `SELECT ${SUMMARY}, items, extra FROM packs WHERE hidden = 0 AND (created, id) > (?, ?) ORDER BY created, id LIMIT ?`,
  dumpPacksFirst: 'SELECT * FROM packs ORDER BY created, id LIMIT ?',
  dumpPacksAfter: 'SELECT * FROM packs WHERE (created, id) > (?, ?) ORDER BY created, id LIMIT ?',
  dumpStarsFirst: 'SELECT * FROM stars ORDER BY pack_id, who LIMIT ?',
  dumpStarsAfter: 'SELECT * FROM stars WHERE (pack_id, who) > (?, ?) ORDER BY pack_id, who LIMIT ?',
  /** `?` is the game; one pack more than the catalog holds, to tell whether there are others. */
  catalog: `SELECT ${SUMMARY}, sketch FROM packs WHERE game = ? AND hidden = 0 ORDER BY stars DESC, updated DESC, id LIMIT ${LIBRARY.catalogMax + 1}`,
};

/**
 * A list page's query. Bindings: the game (when `game`), then for a search the scan limit and
 * the search text, then the row limit and offset.
 */
export function listSql(q: Pick<ListQuery, 'sort'> & { game: boolean; search: boolean }): string {
  const where = q.game ? 'game = ? AND hidden = 0' : 'hidden = 0';
  const order = q.sort === 'new' ? 'updated DESC, id' : 'stars DESC, updated DESC, id';
  // instr, not LIKE: the search is plain text, so % and _ are just characters.
  return q.search
    ? `SELECT ${SUMMARY} FROM (SELECT ${SUMMARY}, search FROM packs WHERE ${where} ORDER BY ${order} LIMIT ?)
        WHERE instr(search, ?) > 0 ORDER BY ${order} LIMIT ? OFFSET ?`
    : `SELECT ${SUMMARY} FROM packs WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`;
}

const MINUTE = 60_000;
type Row = Record<string, SqlValue>;
const EVERYONE = '*';

/** A stored cover as listed: `{ cover }`, or nothing. */
function coverIn(r: Row): { cover?: CoverSpec } {
  if (typeof r.cover !== 'string') return {};
  try {
    const cover = readCover(JSON.parse(r.cover));
    return cover ? { cover } : {};
  } catch {
    return {};
  }
}

const summary = (r: Row): PackSummary => ({
  id: String(r.id), game: r.game as LibraryGame, name: String(r.name), blurb: String(r.blurb),
  count: Number(r.count), stars: Number(r.stars), created: Number(r.created), updated: Number(r.updated),
  ...(typeof r.username === 'string' && r.username ? { username: r.username } : {}),
  ...coverIn(r),
});
const full = (r: Row): FullPack => ({ ...summary(r), items: JSON.parse(String(r.items)), extra: JSON.parse(String(r.extra)) });

export class Library {
  private readonly sql: SqlStorageLike;
  /** The UTC day older quota rows were last deleted on. */
  private sweptDay = '';
  /** Searches kept in memory: each address's in the last minute, and everyone's today (`searchDay`). */
  private searchTimes = new Map<string, number[]>();
  private searchPruned = 0;
  private searchDay = '';
  private searchesToday = 0;
  private searchesUnwritten = 0;

  constructor(ctx: SqlStateLike) {
    this.sql = ctx.storage.sql;
    for (const s of SCHEMA) this.sql.exec(s);
    for (const c of ADDED_COLUMNS) {
      if (hasColumn(this.sql, c.name)) continue;
      this.sql.exec(`ALTER TABLE packs ADD COLUMN ${c.name} ${c.type}`);
      if (c.name === 'sketch') this.addSketches();
    }
  }

  /** Works out the sketch of the packs stored before there were any, one at a time so few items are in memory at once. */
  private addSketches(): void {
    const ids = this.rows('SELECT id FROM packs ORDER BY created DESC, id LIMIT ?', LIBRARY.sketchBackfill).map((r) => String(r.id));
    for (const id of ids) {
      const r = this.rows('SELECT game, items, extra FROM packs WHERE id = ?', id)[0];
      try {
        this.sql.exec('UPDATE packs SET sketch = ? WHERE id = ?', sketchOf(r.game as LibraryGame, JSON.parse(String(r.items)), JSON.parse(String(r.extra))), id);
      } catch {
        // A pack that cannot be read is listed without one.
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const op = (await request.json()) as LibraryOp;
    // The export is written out as text around the stored JSON, never parsed and re-serialised.
    if (op.op === 'export') return new Response(this.exportPage(op.after), { headers: { 'content-type': 'application/json' } });
    if (op.op === 'dump') return this.dumpPage(op);
    return Response.json(this.apply(op, Date.now()));
  }

  private rows(query: string, ...bindings: SqlValue[]): Row[] {
    return this.sql.exec<Row>(query, ...bindings).toArray();
  }

  /**
   * `{"packs": [...], "next": cursor or null}`: the next `EXPORT_PAGE` packs not hidden, each with
   * its stored items and extras spliced in as they are. `next` is "<created>:<id>" of the last.
   */
  private exportPage(after: ExportCursor | null): string {
    const rows = after
      ? this.rows(SQL.exportAfter, after.created, after.id, EXPORT_PAGE + 1)
      : this.rows(SQL.exportFirst, EXPORT_PAGE + 1);
    const page = rows.slice(0, EXPORT_PAGE);
    const packs = page.map((r) => {
      const head = JSON.stringify(summary(r));
      return `${head.slice(0, -1)},"items":${String(r.items)},"extra":${String(r.extra)}}`;
    });
    const last = page.at(-1);
    const next = rows.length > EXPORT_PAGE && last ? JSON.stringify(`${Number(last.created)}:${String(last.id)}`) : 'null';
    return `{"packs":[${packs.join(',')}],"next":${next}}`;
  }

  /** Raw SQLite rows, including hidden packs and the stored JSON text in items and extra. */
  private dumpPage({ table, after }: DumpOp): Response {
    const size = DUMP_PAGE[table];
    const rows = table === 'packs'
      ? (after ? this.rows(SQL.dumpPacksAfter, after.created, after.id, size + 1) : this.rows(SQL.dumpPacksFirst, size + 1))
      : (after ? this.rows(SQL.dumpStarsAfter, after.packId, after.who, size + 1) : this.rows(SQL.dumpStarsFirst, size + 1));
    let next = null;
    if (rows.length > size) {
      rows.pop();
      const last = rows[rows.length - 1];
      next = table === 'packs' ? `packs:${last.created}:${last.id}` : `stars:${last.pack_id}:${last.who}`;
    }
    return Response.json({ table, rows, next });
  }

  private apply(op: Exclude<LibraryOp, { op: 'export' | 'dump' }>, now: number): LibraryReply {
    switch (op.op) {
      case 'publish': return this.publish(op.owner, op.pack, now);
      case 'list': return this.list(op.query, op.viewer, op.from ?? '', now);
      case 'catalog': return this.catalog(op.game);
      case 'get': return this.get(op.id, op.viewer);
      case 'star': return this.star(op.id, op.who, op.on, now);
      case 'hide': return this.hide(op.id, op.hidden);
    }
  }

  private catalog(game: LibraryGame): LibraryReply {
    const rows = this.rows(SQL.catalog, game);
    const packs = rows.slice(0, LIBRARY.catalogMax).map((r) => ({ ...summary(r), ...(r.sketch ? { sketch: String(r.sketch) } : {}) }));
    return { ok: true, packs, more: rows.length > LIBRARY.catalogMax };
  }

  private published(day: string, who: string): number {
    return Number(this.rows('SELECT n FROM publishes WHERE day = ? AND who = ?', day, who)[0]?.n ?? 0);
  }

  private count(day: string, who: string): void {
    this.sql.exec('INSERT INTO publishes (day, who, n) VALUES (?, ?, 1) ON CONFLICT (day, who) DO UPDATE SET n = n + 1', day, who);
  }

  /** Same pass and same phone id: that entry is replaced, username and cover included (hidden stays hidden); else a new one. */
  private publish(owner: string, p: PublishPack, now: number): LibraryReply {
    const day = utcDay(now);
    if (this.published(day, EVERYONE) >= LIBRARY.publishesPerDay) return refuse('publish', 'everyone', untilTomorrow(now));
    if (this.published(day, owner) >= LIBRARY.publishesPerSessionPerDay) return refuse('publish', 'phone', untilTomorrow(now));
    this.sql.exec('DELETE FROM publishes WHERE day <> ?', day);
    this.count(day, EVERYONE);
    this.count(day, owner);
    const search = `${searchText(p.name)}\n${searchText(p.blurb)}`;
    const items = JSON.stringify(p.items);
    const extra = JSON.stringify(p.extra);
    const username = p.username ?? null;
    const cover = p.cover ? JSON.stringify(p.cover) : null;
    const sketch = sketchOf(p.game, p.items, p.extra);
    const had = this.rows('SELECT id FROM packs WHERE owner = ? AND game = ? AND local_id = ?', owner, p.game, p.localId)[0];
    if (had) {
      this.sql.exec('UPDATE packs SET name = ?, blurb = ?, count = ?, items = ?, extra = ?, search = ?, updated = ?, username = ?, cover = ?, sketch = ? WHERE id = ?',
        p.name, p.blurb, p.count, items, extra, search, now, username, cover, sketch, String(had.id));
      return { ok: true, id: String(had.id), created: false };
    }
    const id = toBase64url(crypto.getRandomValues(new Uint8Array(9)));
    this.sql.exec('INSERT INTO packs (id, game, name, blurb, count, items, extra, search, created, updated, owner, local_id, username, cover, sketch) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, p.game, p.name, p.blurb, p.count, items, extra, search, now, now, owner, p.localId, username, cover, sketch);
    return { ok: true, id, created: true };
  }

  /**
   * Most stars first (newest among equals), or newest first; 30 a page; `more` when another page
   * has some. A search looks through the first `LIBRARY.searchScan` packs of that order only, so
   * no request reads more rows than that (the order itself comes from an index).
   */
  private list(q: ListQuery, viewer: string | undefined, from: string, now: number): LibraryReply {
    if (q.q) {
      const refused = this.searchGate(from, now);
      if (refused) return refused;
    }
    const text = listSql({ sort: q.sort, game: q.game !== null, search: q.q !== '' });
    const args: SqlValue[] = [...(q.game ? [q.game] : []), ...(q.q ? [LIBRARY.searchScan, q.q] : []), LIBRARY.pageSize + 1, (q.page - 1) * LIBRARY.pageSize];
    const rows = this.rows(text, ...args);
    const packs = rows.slice(0, LIBRARY.pageSize).map(summary);
    return { ok: true, packs: this.markStarred(packs, viewer), more: rows.length > LIBRARY.pageSize };
  }

  private markStarred<T extends PackSummary>(packs: T[], viewer?: string): T[] {
    if (!viewer || !packs.length) return packs;
    const mine = new Set(this.rows(`SELECT pack_id FROM stars WHERE who = ? AND pack_id IN (${packs.map(() => '?').join(', ')})`, viewer, ...packs.map((p) => p.id)).map((r) => String(r.pack_id)));
    return packs.map((p) => ({ ...p, starred: mine.has(p.id) }));
  }

  private get(id: string, viewer?: string): LibraryReply {
    const row = this.rows(`SELECT ${SUMMARY}, items, extra FROM packs WHERE id = ? AND hidden = 0`, id)[0];
    return row ? { ok: true, pack: this.markStarred([full(row)], viewer)[0] } : { ok: false, status: 404 };
  }

  /**
   * Counts one search from `from` before any pack is read: refused past the address's allowance
   * for the last minute or everyone's for the UTC day, else undefined. The address windows live in
   * memory only (losing them on a restart costs a minute's allowance at most); everyone's count is
   * read back from `quotas` on a cold start or a new day and written every `searchFlushEvery`.
   */
  private searchGate(from: string, now: number): LibraryLimit | undefined {
    const day = utcDay(now);
    if (this.searchDay !== day) {
      this.searchDay = day;
      this.searchesToday = this.quota(day, 'search', EVERYONE);
      this.searchesUnwritten = 0;
    }
    if (this.searchesToday >= LIBRARY.searchesPerDay) return refuse('search', 'everyone', untilTomorrow(now));
    if (now - this.searchPruned >= MINUTE) {
      this.searchTimes = pruneWindows(this.searchTimes, MINUTE, now);
      this.searchPruned = now;
    }
    const taken = takeWindow(this.searchTimes.get(from) ?? [], LIBRARY.searchesPerAddressPerMinute, MINUTE, now);
    if (!taken.ok) return refuse('search', 'address', taken.retryAfter);
    this.searchTimes.set(from, taken.times);
    this.searchesToday++;
    if (++this.searchesUnwritten >= LIBRARY.searchFlushEvery) {
      this.sweep(day);
      this.sql.exec('INSERT INTO quotas (day, kind, who, n) VALUES (?, ?, ?, ?) ON CONFLICT (day, kind, who) DO UPDATE SET n = max(n, excluded.n)',
        day, 'search', EVERYONE, this.searchesToday);
      this.searchesUnwritten = 0;
    }
    return undefined;
  }

  private quota(day: string, kind: string, who: string): number {
    return Number(this.rows('SELECT n FROM quotas WHERE day = ? AND kind = ? AND who = ?', day, kind, who)[0]?.n ?? 0);
  }

  /** Deletes quota rows from before `day`, once per UTC day. */
  private sweep(day: string): void {
    if (this.sweptDay === day) return;
    this.sql.exec('DELETE FROM quotas WHERE day < ?', day);
    this.sweptDay = day;
  }

  /**
   * One star per pass per pack; the count moves by one only when the vote changes. A change
   * counts against the pass's and everyone's daily allowances; the same vote again is free.
   */
  private star(id: string, who: string, on: boolean, now: number): LibraryReply {
    const pack = this.rows('SELECT stars FROM packs WHERE id = ? AND hidden = 0', id)[0];
    if (!pack) return { ok: false, status: 404 };
    const had = this.rows('SELECT 1 AS x FROM stars WHERE pack_id = ? AND who = ?', id, who).length > 0;
    // The same vote again writes nothing.
    if (had === on) return { ok: true, stars: Number(pack.stars), starred: on };
    const day = utcDay(now);
    if (this.quota(day, 'star', EVERYONE) >= LIBRARY.starChangesPerDay) return refuse('star', 'everyone', untilTomorrow(now));
    if (this.quota(day, 'star', who) >= LIBRARY.starChangesPerSessionPerDay) return refuse('star', 'phone', untilTomorrow(now));
    this.sweep(day);
    this.sql.exec(`INSERT INTO quotas (day, kind, who, n) VALUES (?, 'star', ?, 1), (?, 'star', ?, 1)
      ON CONFLICT (day, kind, who) DO UPDATE SET n = n + 1`, day, EVERYONE, day, who);
    if (on) this.sql.exec('INSERT INTO stars (pack_id, who) VALUES (?, ?)', id, who);
    else this.sql.exec('DELETE FROM stars WHERE pack_id = ? AND who = ?', id, who);
    const stars = Number(pack.stars) + (on ? 1 : -1);
    this.sql.exec('UPDATE packs SET stars = ? WHERE id = ?', stars, id);
    return { ok: true, stars, starred: on };
  }

  private hide(id: string, hidden: boolean): LibraryReply {
    const row = this.rows('SELECT game FROM packs WHERE id = ?', id)[0];
    if (!row) return { ok: false, status: 404 };
    this.sql.exec('UPDATE packs SET hidden = ? WHERE id = ?', hidden ? 1 : 0, id);
    return { ok: true, game: row.game as LibraryGame };
  }
}

const refuse = (what: LibraryLimit['what'], scope: LibraryLimit['scope'], retryAfter: number): LibraryLimit =>
  ({ ok: false, status: 429, scope, retryAfter, what });

/** Sends one operation to the library object. */
export async function libraryOp(ns: DurableObjectNamespaceLike, op: LibraryOp): Promise<LibraryReply> {
  const stub = ns.get(ns.idFromName('library'));
  const res = await stub.fetch('https://library.internal/', { method: 'POST', body: JSON.stringify(op) });
  return (await res.json()) as LibraryReply;
}
