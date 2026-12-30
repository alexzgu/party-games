// The Library object's SQLite schema and fixed queries on Node's in-memory SQLite: every list,
// catalog and export query is served by an index in order (no temporary sort), an older library
// migrates in place, and the export cursor walks packs with equal creation times exactly once.
import { describe, expect, it } from 'vitest';
import type { SqlStorageLike, SqlValue } from './env';
import { DUMP_PAGE, EXPORT_PAGE, Library, listSql, SQL } from './libraryObject';
import { fakeSql } from './testing';
import { sketchOf } from '../../src/lib/packSketch';

const plan = (sql: SqlStorageLike, query: string, ...args: SqlValue[]): string =>
  sql.exec<{ detail: string }>(`EXPLAIN QUERY PLAN ${query}`, ...args).toArray().map((r) => r.detail).join('\n');

const indexes = (sql: SqlStorageLike): string[] =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'packs' AND name NOT LIKE 'sqlite_%' ORDER BY name").toArray().map((r) => r.name);

function insert(sql: SqlStorageLike, id: string, created: number, over: { hidden?: number; game?: string } = {}): void {
  sql.exec(`INSERT INTO packs (id, game, name, blurb, count, items, search, created, updated, hidden, owner, local_id)
    VALUES (?, ?, ?, '', 1, '["x"]', '', ?, ?, ?, 'fake-owner', ?)`, id, over.game ?? 'quick', `Pack ${id}`, created, created, over.hidden ?? 0, id);
}

async function exportAll(lib: Library): Promise<{ ids: string[]; pages: number }> {
  const ids: string[] = [];
  let after: { created: number; id: string } | null = null;
  let pages = 0;
  for (;;) {
    pages++;
    const res = await lib.fetch(new Request('https://library.internal/', { method: 'POST', body: JSON.stringify({ op: 'export', after }) }));
    const page = (await res.json()) as { packs: { id: string }[]; next: string | null };
    ids.push(...page.packs.map((p) => p.id));
    if (!page.next) return { ids, pages };
    const [created, id] = [Number(page.next.slice(0, page.next.indexOf(':'))), page.next.slice(page.next.indexOf(':') + 1)];
    after = { created, id };
  }
}

describe('library schema', () => {
  it('serves the catalog, the game lists and the export from indexes, never a temporary B-tree', () => {
    const sql = fakeSql();
    new Library({ storage: { sql } });
    const checks: [string, string][] = [
      [plan(sql, SQL.catalog, 'dial'), 'packs_by_stars_id'],
      [plan(sql, listSql({ sort: 'stars', game: true, search: false }), 'dial', 31, 0), 'packs_by_stars_id'],
      [plan(sql, listSql({ sort: 'new', game: true, search: false }), 'dial', 31, 0), 'packs_by_new_id'],
      [plan(sql, listSql({ sort: 'stars', game: true, search: true }), 'dial', 2000, 'road', 31, 0), 'packs_by_stars_id'],
      [plan(sql, listSql({ sort: 'new', game: true, search: true }), 'dial', 2000, 'road', 31, 0), 'packs_by_new_id'],
      [plan(sql, SQL.exportFirst, EXPORT_PAGE + 1), 'packs_by_export'],
      [plan(sql, SQL.exportAfter, 5, 'AAAAAAAAAAAA', EXPORT_PAGE + 1), 'packs_by_export'],
      [plan(sql, SQL.dumpPacksFirst, DUMP_PAGE.packs + 1), 'packs_by_dump'],
      [plan(sql, SQL.dumpPacksAfter, 5, 'AAAAAAAAAAAA', DUMP_PAGE.packs + 1), 'packs_by_dump'],
      [plan(sql, SQL.dumpStarsAfter, 'AAAAAAAAAAAA', 'fake-voter', DUMP_PAGE.stars + 1), 'PRIMARY KEY'],
    ];
    for (const [detail, index] of checks) {
      expect(detail).toContain(index);
      expect(detail).not.toMatch(/TEMP B-TREE/);
    }
  });

  it('migrates a library from before these indexes, keeping its packs, and does it again harmlessly', () => {
    const sql = fakeSql();
    sql.exec(`CREATE TABLE packs (
      id TEXT PRIMARY KEY, game TEXT NOT NULL, name TEXT NOT NULL, blurb TEXT NOT NULL,
      count INTEGER NOT NULL, items TEXT NOT NULL, extra TEXT NOT NULL DEFAULT '{}', search TEXT NOT NULL,
      created INTEGER NOT NULL, updated INTEGER NOT NULL, stars INTEGER NOT NULL DEFAULT 0,
      hidden INTEGER NOT NULL DEFAULT 0, owner TEXT NOT NULL, local_id TEXT NOT NULL)`);
    sql.exec('CREATE UNIQUE INDEX packs_by_owner ON packs (owner, game, local_id)');
    sql.exec('CREATE INDEX packs_by_stars ON packs (game, hidden, stars DESC, updated DESC)');
    sql.exec('CREATE INDEX packs_by_new ON packs (game, hidden, updated DESC)');
    sql.exec('CREATE TABLE stars (pack_id TEXT NOT NULL, who TEXT NOT NULL, PRIMARY KEY (pack_id, who)) WITHOUT ROWID');
    sql.exec('CREATE TABLE publishes (day TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, who)) WITHOUT ROWID');
    for (let i = 0; i < 3; i++) insert(sql, `OLDPACK0000${i}`, i);
    sql.exec("INSERT INTO stars VALUES ('OLDPACK00000', 'someone')");
    sql.exec("INSERT INTO publishes VALUES ('2026-12-01', '*', 3)");
    const want = ['packs_by_dump', 'packs_by_export', 'packs_by_new_id', 'packs_by_owner', 'packs_by_stars_id'];
    for (let wake = 0; wake < 2; wake++) {
      new Library({ storage: { sql } });
      expect(indexes(sql)).toEqual(want);
      expect(sql.exec('SELECT id FROM packs ORDER BY id').toArray()).toEqual([0, 1, 2].map((i) => ({ id: `OLDPACK0000${i}` })));
      expect(sql.exec('SELECT * FROM stars').toArray()).toHaveLength(1);
      expect(sql.exec('SELECT * FROM publishes').toArray()).toHaveLength(1);
      expect(sql.exec('SELECT * FROM quotas').toArray()).toEqual([]);
      const cols = sql.exec('PRAGMA table_info(packs)').toArray().map((c) => c.name);
      expect(cols).toEqual(expect.arrayContaining(['username', 'cover', 'sketch']));
      // Packs from before sketches get theirs on the first wake.
      expect(sql.exec('SELECT DISTINCT sketch FROM packs').toArray()).toEqual([{ sketch: sketchOf('quick', ['x']) }]);
    }
  });

  it('exports every visible pack once in (created, id) order, across pages that split equal creation times', async () => {
    const sql = fakeSql();
    const lib = new Library({ storage: { sql } });
    const want: string[] = [];
    // Three creation times, each shared by more packs than a page holds; ids inserted out of order.
    for (const created of [300, 100, 200]) {
      for (let i = EXPORT_PAGE + 2; i >= 0; i--) {
        const id = `T${created}x${String(i).padStart(7, '0')}`;
        insert(sql, id, created, { hidden: i === 3 ? 1 : 0, game: i % 2 ? 'dial' : 'quick' });
        if (i !== 3) want.push(id);
      }
    }
    want.sort((a, b) => a.localeCompare(b));
    const { ids, pages } = await exportAll(lib);
    expect(ids).toEqual(want);
    expect(new Set(ids).size).toBe(ids.length);
    expect(pages).toBe(Math.ceil(want.length / EXPORT_PAGE));
  });
});
