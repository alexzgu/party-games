// The community library through the worker's fetch handler: fake env, the Library object on an
// in-memory SQLite database, passes from the fake magic words. No network, no real secret.
import { sketchOf } from '../../src/lib/packSketch';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { LIBRARY } from './library';
import { untilTomorrow } from './limits';
import { SITE, fakeCtx, fakeEnv, fakeLibrary, fakeSql } from './testing';
import { DUMP_PAGE, EXPORT_PAGE } from './libraryObject';
import type { Env, ExecutionContextLike } from './env';
import { clearCached } from './readCache';

const W = 'https://jerkbox-wizard.test';
let ip = 0;

function call(env: Env, path: string, init: RequestInit & { pass?: string; ctx?: ExecutionContextLike } = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has('origin')) headers.set('origin', SITE);
  if (!headers.get('origin')) headers.delete('origin'); // origin '' stands for a tool with no Origin
  if (init.pass) headers.set('authorization', `Bearer ${init.pass}`);
  headers.set('cf-connecting-ip', `203.0.113.${ip}`);
  return worker.fetch(new Request(W + path, { ...init, headers }), env, init.ctx ?? fakeCtx());
}
const body = async <T = Record<string, unknown>>(r: Response | Promise<Response>) => (await (await r).json()) as T;

/** A fresh pass, each from its own address so the daily redemption cap never bites. */
async function passFor(env: Env): Promise<string> {
  ip++;
  const res = await call(env, '/redeem', { method: 'POST', body: JSON.stringify({ phrase: 'test phrase one' }) });
  expect(res.status).toBe(200);
  return (await body<{ token: string }>(res)).token;
}

const PACK = { game: 'dial', name: 'Road Trip', blurb: 'Snacks, maps and 100% fights', localId: 'my-road-trip', items: [{ left: 'Bad snack', right: 'Good snack' }] };
const publish = (env: Env, pass: string, over: Record<string, unknown> = {}) =>
  call(env, '/library/packs', { method: 'POST', pass, body: JSON.stringify({ ...PACK, ...over }) });
type Listed = { packs: { id: string; name: string; stars: number; count: number; starred?: boolean }[]; more: boolean };
const list = (env: Env, query = '', pass?: string) => body<Listed>(call(env, `/library/packs${query}`, { pass }));
const names = async (env: Env, query = '') => (await list(env, query)).packs.map((p) => p.name);

afterEach(() => {
  vi.restoreAllMocks();
  clearCached();
});

/** Runs `fn` with some LIBRARY settings changed, putting them back after. */
async function withLimits(over: Partial<typeof LIBRARY>, fn: () => Promise<void>): Promise<void> {
  const saved = { ...LIBRARY };
  Object.assign(LIBRARY, over);
  try {
    await fn();
  } finally {
    Object.assign(LIBRARY, saved);
  }
}

describe('library', () => {
  it('publishes with a pass, updates the same pack from the same pass, and lists for anyone', async () => {
    const env = fakeEnv();
    expect((await publish(env, '')).status).toBe(401);
    const pass = await passFor(env);
    const first = await body<{ id: string; created: boolean }>(publish(env, pass));
    expect(first).toEqual({ id: expect.stringMatching(/^[\w-]{12}$/), created: true });
    const again = await body(publish(env, pass, { name: 'Road Trip 2', items: [...PACK.items, { left: 'Short drive', right: 'Long drive' }] }));
    expect(again).toEqual({ id: first.id, created: false });
    // Another pass with the same phone id is another entry.
    expect((await body(publish(env, await passFor(env)))).created).toBe(true);
    const all = await list(env);
    expect(all.packs.map((p) => [p.name, p.count])).toEqual([['Road Trip', 1], ['Road Trip 2', 2]]);
    const one = await body<{ pack: Record<string, unknown> }>(call(env, `/library/packs/${first.id}`));
    expect(one.pack).toMatchObject({ id: first.id, game: 'dial', name: 'Road Trip 2', count: 2, stars: 0, items: [PACK.items[0], { left: 'Short drive', right: 'Long drive' }], extra: {} });
    expect(one.pack).not.toHaveProperty('owner');
    expect((await call(env, '/library/packs/AAAAAAAAAAAA')).status).toBe(404);
  });

  it('refuses a pack it cannot take, with 400, and an oversized body with 413', async () => {
    const env = fakeEnv();
    const pass = await passFor(env);
    const bad = await publish(env, pass, { game: 'salad' });
    expect(bad.status).toBe(400);
    expect((await body<{ error: { type: string } }>(bad)).error.type).toBe('invalid_request_error');
    expect((await publish(env, pass, { items: Array.from({ length: 401 }, (_, i) => ({ left: `a${i}`, right: `b${i}` })) })).status).toBe(400);
    expect((await publish(env, pass, { blurb: 'x'.repeat(80_000) })).status).toBe(413);
  });

  it('searches names and blurbs only, any case, with % and _ as plain characters; filters by game; pages by 30', async () => {
    const env = fakeEnv();
    const pass = await passFor(env);
    await publish(env, pass);
    await publish(env, pass, { localId: 'b', name: 'Office Party', blurb: 'Printer_jams', items: [{ left: 'Road', right: 'Trip' }] });
    await publish(env, pass, { localId: 'c', game: 'quick', name: 'Quick Road', blurb: '', items: ['things in a car'] });
    expect(await names(env, '?q=ROAD')).toEqual(['Quick Road', 'Road Trip']);
    expect(await names(env, '?game=dial&q=road')).toEqual(['Road Trip']);
    expect(await names(env, '?q=100%25')).toEqual(['Road Trip']);
    expect(await names(env, '?q=r_jams')).toEqual(['Office Party']);
    expect(await names(env, '?q=%25')).toEqual(['Road Trip']);
    expect(await names(env, '?q=_')).toEqual(['Office Party']);
    expect((await call(env, '/library/packs?sort=best')).status).toBe(400);
    for (let i = 0; i < LIBRARY.pageSize; i++) await publish(env, pass, { localId: `p${i}`, name: `Pack ${i}` });
    const page1 = await list(env, '?game=dial');
    const page2 = await list(env, '?game=dial&page=2');
    expect([page1.packs.length, page1.more, page2.packs.length, page2.more]).toEqual([30, true, 2, false]);
  });

  it('stars once per pass, lists the most stars first, then newest, and marks what the pass starred', async () => {
    const env = fakeEnv();
    const [a, b] = [await passFor(env), await passFor(env)];
    let t = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => (t += 1000));
    const old = await body<{ id: string }>(publish(env, a, { localId: 'old', name: 'Old' }));
    const mid = await body<{ id: string }>(publish(env, a, { localId: 'mid', name: 'Mid' }));
    await publish(env, a, { localId: 'new', name: 'New' });
    expect(await names(env)).toEqual(['New', 'Mid', 'Old']);
    const star = (id: string, pass: string, method = 'POST') => call(env, `/library/packs/${id}/star`, { method, pass });
    expect((await star(old.id, '')).status).toBe(401);
    expect(await body(star(old.id, a))).toEqual({ stars: 1, starred: true });
    expect(await body(star(old.id, a))).toEqual({ stars: 1, starred: true });
    expect(await body(star(old.id, b))).toEqual({ stars: 2, starred: true });
    expect(await body(star(mid.id, b))).toEqual({ stars: 1, starred: true });
    expect(await names(env)).toEqual(['Old', 'Mid', 'New']);
    expect(await names(env, '?sort=new')).toEqual(['New', 'Mid', 'Old']);
    expect((await list(env, '', a)).packs.map((p) => p.starred)).toEqual([true, false, false]);
    expect((await list(env)).packs[0]).not.toHaveProperty('starred');
    expect(await body(star(old.id, a, 'DELETE'))).toEqual({ stars: 1, starred: false });
    expect(await body(star(old.id, a, 'DELETE'))).toEqual({ stars: 1, starred: false });
    expect((await star('AAAAAAAAAAAA', a)).status).toBe(404);
  });

  it(`takes ${LIBRARY.publishesPerSessionPerDay} publishes per pass and ${LIBRARY.publishesPerDay} in all per UTC day`, async () => {
    const env = fakeEnv();
    const pass = await passFor(env);
    let now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    for (let i = 0; i < LIBRARY.publishesPerSessionPerDay; i++) expect((await publish(env, pass)).status).toBe(200);
    const refused = await publish(env, pass);
    expect([refused.status, refused.headers.get('x-wizard-reason'), refused.headers.get('access-control-allow-origin')]).toEqual([429, 'library', SITE]);
    expect(Number(refused.headers.get('retry-after'))).toBe(Math.ceil(untilTomorrow(now)));
    now += untilTomorrow(now) * 1000 + 1000;
    expect((await publish(env, pass)).status).toBe(200);

    const everyone = fakeEnv();
    const saved = LIBRARY.publishesPerDay;
    LIBRARY.publishesPerDay = 3;
    try {
      for (let i = 0; i < 3; i++) expect((await publish(everyone, await passFor(everyone))).status).toBe(200);
      const full = await publish(everyone, await passFor(everyone));
      expect([full.status, full.headers.get('x-wizard-reason')]).toEqual([429, 'library']);
    } finally {
      LIBRARY.publishesPerDay = saved;
    }
  });

  it('hides a pack only with the owner secret, and never without one set', async () => {
    const pass = await passFor(fakeEnv());
    for (const secret of [undefined, '']) {
      const env = fakeEnv({ LIBRARY_ADMIN: secret });
      const { id } = await body<{ id: string }>(publish(env, pass));
      for (const auth of ['', 'Bearer ', 'Bearer undefined', 'Bearer x']) {
        expect((await call(env, `/library/packs/${id}/hide`, { method: 'POST', headers: { authorization: auth } })).status).toBe(403);
      }
    }
    const env = fakeEnv({ LIBRARY_ADMIN: 'fake-admin-secret-for-tests' });
    const { id } = await body<{ id: string }>(publish(env, pass));
    const hide = (auth: string, hidden?: boolean) =>
      call(env, `/library/packs/${id}/hide`, { method: 'POST', headers: { authorization: auth }, body: hidden === undefined ? undefined : JSON.stringify({ hidden }) });
    expect((await hide('Bearer fake-admin-secret-for-test', true)).status).toBe(403);
    // Only an explicit {"hidden": true|false} changes anything; a long body is refused unread.
    expect((await hide('Bearer fake-admin-secret-for-tests')).status).toBe(400);
    const long = await call(env, `/library/packs/${id}/hide`, { method: 'POST', headers: { authorization: 'Bearer fake-admin-secret-for-tests' }, body: JSON.stringify({ hidden: true, pad: 'x'.repeat(300) }) });
    expect(long.status).toBe(413);
    expect(await names(env)).toEqual(['Road Trip']);
    expect((await hide('Bearer fake-admin-secret-for-tests', true)).status).toBe(200);
    expect(await names(env)).toEqual([]);
    expect((await call(env, `/library/packs/${id}`)).status).toBe(404);
    expect((await body<{ packs: unknown[] }>(call(env, '/library/export'))).packs).toEqual([]);
    // An update from its owner leaves it hidden.
    await publish(env, pass, { name: 'Back again?' });
    expect(await names(env)).toEqual([]);
    expect((await hide('Bearer fake-admin-secret-for-tests', false)).status).toBe(200);
    expect(await names(env)).toEqual(['Back again?']);
  });

  it(`exports every pack that is not hidden, without owners, ${EXPORT_PAGE} a page by a cursor`, async () => {
    const env = fakeEnv();
    const pass = await passFor(env);
    let t = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => (t += 1000));
    await publish(env, pass, { game: 'forehead', items: ['Shrek'], extra: { emoji: '📺' } });
    for (let i = 0; i < EXPORT_PAGE; i++) await publish(env, pass, { localId: `p${i}`, name: `Pack ${i}` });
    type Page = { packs: Record<string, unknown>[]; next: string | null };
    const first = await body<Page>(call(env, '/library/export', { headers: { origin: '' } }));
    expect(first.packs).toHaveLength(EXPORT_PAGE);
    expect(first.packs[0]).toMatchObject({ game: 'forehead', items: ['Shrek'], extra: { emoji: '📺' } });
    expect(Object.keys(first.packs[0]).sort()).toEqual(['blurb', 'count', 'created', 'extra', 'game', 'id', 'items', 'name', 'stars', 'updated']);
    expect(first.next).toMatch(/^\d+:[\w-]{12}$/);
    // A pack published meanwhile comes after the cursor, so nothing is skipped or repeated.
    await publish(env, pass, { localId: 'late', name: 'Late' });
    const second = await body<Page>(call(env, `/library/export?after=${first.next}`));
    expect(second.packs.map((p) => p.name)).toEqual([`Pack ${EXPORT_PAGE - 1}`, 'Late']);
    expect(second.next).toBeNull();
    expect((await call(env, '/library/export?after=nope')).status).toBe(400);
  });

  it('stores the username sent with a pack and returns it in the list, the preview and the export', async () => {
    const env = fakeEnv();
    const pass = await passFor(env);
    const { id } = await body<{ id: string }>(publish(env, pass, { username: '  Sneaky   Otter ' }));
    await publish(env, pass, { localId: 'old-app', name: 'Old App' }); // an app from before usernames
    await publish(env, pass, { localId: 'bad', name: 'Bad Name', username: 'x'.repeat(25) });
    type Row = Record<string, unknown>;
    const rows = (await body<{ packs: Row[] }>(call(env, '/library/packs?sort=new'))).packs;
    expect(Object.fromEntries(rows.map((p) => [p.name, p.username]))).toEqual({ 'Bad Name': undefined, 'Old App': undefined, 'Road Trip': 'Sneaky Otter' });
    expect(rows.filter((p) => Object.hasOwn(p, 'username'))).toHaveLength(1);
    expect((await body<{ pack: Row }>(call(env, `/library/packs/${id}`))).pack.username).toBe('Sneaky Otter');
    const exported = (await body<{ packs: Row[] }>(call(env, '/library/export'))).packs;
    expect(exported.map((p) => p.username).sort()).toEqual(['Sneaky Otter', undefined, undefined]);
    // Search stays names and descriptions only.
    expect(await names(env, '?q=otter')).toEqual([]);
    // An update carries the username it is sent with.
    await publish(env, pass, { username: 'Jolly Moose' });
    expect((await body<{ pack: Row }>(call(env, `/library/packs/${id}`))).pack.username).toBe('Jolly Moose');
  });

  it('stores a designed cover, lists it, drops a bad one and forgets one taken off', async () => {
    const env = fakeEnv();
    const pass = await passFor(env);
    const cover = { palette: 'ocean', pattern: 'waves', emojis: ['🌊'] };
    const { id } = await body<{ id: string }>(publish(env, pass, { cover: { ...cover, title: 'x', url: 'https://example.com' } }));
    await publish(env, pass, { localId: 'bad', name: 'Bad Cover', cover: { ...cover, emojis: ['<img>'] } });
    const listed = async () => Object.fromEntries((await body<{ packs: { name: string; cover?: unknown }[] }>(call(env, '/library/packs?sort=new'))).packs.map((p) => [p.name, p.cover]));
    expect(await listed()).toEqual({ 'Bad Cover': undefined, 'Road Trip': cover });
    expect((await body<{ pack: { cover?: unknown } }>(call(env, `/library/packs/${id}`))).pack.cover).toEqual(cover);
    expect((await body<{ packs: { name: string; cover?: unknown }[] }>(call(env, '/library/catalog?game=dial'))).packs.find((p) => p.name === 'Road Trip')?.cover).toEqual(cover);
    expect((await body<{ packs: { name: string; cover?: unknown }[] }>(call(env, '/library/export'))).packs.find((p) => p.name === 'Road Trip')?.cover).toEqual(cover);
    await publish(env, pass, {});
    expect(await listed()).toEqual({ 'Bad Cover': undefined, 'Road Trip': undefined });
    expect((await body<{ packs: { name: string; cover?: unknown }[] }>(call(env, '/library/catalog?game=dial'))).packs.find((p) => p.name === 'Road Trip')?.cover).toBeUndefined();
  });

  it('adds the username column to a library stored before usernames, keeping its packs', async () => {
    const sql = fakeSql();
    sql.exec(`CREATE TABLE packs (
      id TEXT PRIMARY KEY, game TEXT NOT NULL, name TEXT NOT NULL, blurb TEXT NOT NULL,
      count INTEGER NOT NULL, items TEXT NOT NULL, extra TEXT NOT NULL DEFAULT '{}', search TEXT NOT NULL,
      created INTEGER NOT NULL, updated INTEGER NOT NULL, stars INTEGER NOT NULL DEFAULT 0,
      hidden INTEGER NOT NULL DEFAULT 0, owner TEXT NOT NULL, local_id TEXT NOT NULL)`);
    sql.exec(`INSERT INTO packs (id, game, name, blurb, count, items, search, created, updated, owner, local_id)
      VALUES ('AAAAAAAAAAAA', 'dial', 'Older', '', 1, '[{"left":"A","right":"B"}]', 'older
', 1, 1, 'someone', 'x')`);
    const env = fakeEnv({ LIBRARY: fakeLibrary(sql) });
    fakeLibrary(sql); // the object waking again finds the column there
    await publish(env, await passFor(env), { username: 'Jolly Moose' });
    const rows = (await body<{ packs: Record<string, unknown>[] }>(call(env, '/library/packs?sort=new'))).packs;
    expect(Object.fromEntries(rows.map((p) => [p.name, p.username]))).toEqual({ 'Road Trip': 'Jolly Moose', Older: undefined });
  });

  it('writes nothing for a vote that changes nothing', async () => {
    const sql = fakeSql();
    const writes: string[] = [];
    const counting = { exec: <T>(q: string, ...b: (string | number | null)[]) => { if (!/^\s*SELECT/i.test(q)) writes.push(q); return sql.exec<T>(q, ...b); } };
    const env = fakeEnv({ LIBRARY: fakeLibrary(counting) });
    const pass = await passFor(env);
    const { id } = await body<{ id: string }>(publish(env, pass));
    const star = (method: string) => body(call(env, `/library/packs/${id}/star`, { method, pass }));
    expect(await star('POST')).toEqual({ stars: 1, starred: true });
    const before = writes.length;
    expect(await star('POST')).toEqual({ stars: 1, starred: true });
    expect(await star('DELETE')).toEqual({ stars: 0, starred: false });
    expect(await star('DELETE')).toEqual({ stars: 0, starred: false });
    expect(writes.length).toBe(before + 3); // the DELETE, the count and the day's quotas, once
  });

  it(`searches only the first ${LIBRARY.searchScan} packs of the order`, async () => {
    const env = fakeEnv();
    const pass = await passFor(env);
    let t = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => (t += 1000));
    for (const n of ['Road A', 'Road B', 'Road C']) await publish(env, pass, { localId: n, name: n });
    const saved = LIBRARY.searchScan;
    LIBRARY.searchScan = 2;
    try {
      expect(await names(env, '?sort=new&q=road')).toEqual(['Road C', 'Road B']);
    } finally {
      LIBRARY.searchScan = saved;
    }
  });

  it('answers preflights for its methods, refuses other sites and wrong methods', async () => {
    const env = fakeEnv();
    const pre = await call(env, '/library/packs/AAAAAAAAAAAA/star', { method: 'OPTIONS', headers: { 'access-control-request-method': 'DELETE', 'access-control-request-headers': 'authorization' } });
    expect([pre.status, pre.headers.get('access-control-allow-methods'), pre.headers.get('access-control-allow-headers')]).toEqual([204, 'GET, POST, DELETE, OPTIONS', 'authorization']);
    expect((await call(env, '/library/packs', { headers: { origin: 'https://evil.example' } })).status).toBe(403);
    expect((await call(env, '/library/export', { method: 'POST' })).status).toBe(405);
    expect((await call(env, '/library/packs/not-an-id')).status).toBe(404);
    expect((await call(env, '/library/nothing')).status).toBe(404);
    const listed = await call(env, '/library/packs');
    expect([listed.status, listed.headers.get('access-control-allow-origin')]).toEqual([200, SITE]);
  });
});

describe('admin library dump', () => {
  const path = '/library/admin/dump?table=';
  const pass = 'fake-admin';

  it('authenticates before validating the table or cursor and never caches errors', async () => {
    const env = fakeEnv({ LIBRARY_ADMIN: pass });
    for (const query of ['unknown', 'packs&after=bad', 'stars&after=bad']) {
      for (const [token, status] of [['', 401], ['wrong', 403], [pass, 400]] as const) {
        const res = await call(env, path + query, { pass: token });
        expect([res.status, res.headers.get('cache-control')]).toEqual([status, 'no-store']);
      }
    }
    const unset = await call(fakeEnv({ LIBRARY_ADMIN: undefined }), path + 'packs', { pass });
    expect([unset.status, unset.headers.get('cache-control')]).toEqual([403, 'no-store']);
  });

  it('pages every raw pack and star exactly once, including hidden packs and tied keys', async () => {
    const sql = fakeSql();
    const env = fakeEnv({ LIBRARY: fakeLibrary(sql), LIBRARY_ADMIN: pass });
    const id = (i: number) => String(i).padStart(12, '0');
    for (let i = DUMP_PAGE.packs; i >= 0; i--) {
      sql.exec(`INSERT INTO packs (id, game, name, blurb, count, items, extra, search, created, updated, hidden, owner, local_id)
        VALUES (?, 'forehead', 'Cartoons', '', 1, '["Shrek"]', '{"emoji":"📺"}', 'cartoons', 1, 2, ?, 'owner', ?)`,
        id(i), i % 2, `local-${i}`);
    }
    for (let i = 0; i <= DUMP_PAGE.stars; i++) {
      sql.exec('INSERT INTO stars (pack_id, who) VALUES (?, ?)', id(0), String(i).padStart(22, '0'));
    }
    const expected = {
      packs: sql.exec('SELECT * FROM packs ORDER BY created, id').toArray(),
      stars: sql.exec('SELECT * FROM stars ORDER BY pack_id, who').toArray(),
    };
    for (const table of ['packs', 'stars'] as const) {
      const page = async (after = '') => {
        const res = await call(env, path + table + after, { pass });
        expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'no-store']);
        return body<{ table: string; rows: unknown[]; next: string | null }>(res);
      };
      const first = await page();
      expect(first).toEqual({ table, rows: expected[table].slice(0, DUMP_PAGE[table]), next: expect.any(String) });
      const last = await page('&after=' + encodeURIComponent(first.next!));
      expect(last).toEqual({ table, rows: expected[table].slice(DUMP_PAGE[table]), next: null });
    }
  });
});

describe('public library snapshots', () => {
  it('returns only the top 400 visible summaries, with their sketches, for the requested game', async () => {
    const sql = fakeSql();
    const env = fakeEnv({ LIBRARY: fakeLibrary(sql), ANTHROPIC_API_KEY: undefined, SESSION_SECRET: 'fake-session' });
    const pass = await passFor(env);
    const featured = await body<{ id: string }>(publish(env, pass, { username: 'Tester' }));
    const hidden = await body<{ id: string }>(publish(env, pass, { localId: 'hidden' }));
    await publish(env, pass, { localId: 'quick', game: 'quick', items: ['things in a car'] });
    expect((await call(env, `/library/packs/${featured.id}/star`, { method: 'POST', pass })).status).toBe(200);
    sql.exec('UPDATE packs SET hidden = 1, stars = 99 WHERE id = ?', hidden.id);
    for (let i = 0; i < 401; i++) {
      sql.exec(`INSERT INTO packs (id, game, name, blurb, count, items, search, created, updated, owner, local_id)
        VALUES (?, 'dial', 'Pack', '', 1, '[]', '', 0, 0, 'fake-owner', ?)`, `test-${i}`, `test-${i}`);
    }
    const res = await call(env, '/library/catalog?game=dial');
    expect(res.headers.get('cache-control')).toBe('public, max-age=60, s-maxage=300');
    const { packs, more } = await body<Listed>(res);
    expect(packs).toHaveLength(400);
    expect(more).toBe(true);
    expect(packs[0]).toEqual({
      id: featured.id, game: 'dial', name: PACK.name, blurb: PACK.blurb, count: 1, stars: 1, username: 'Tester',
      created: expect.any(Number), updated: expect.any(Number), sketch: sketchOf('dial', PACK.items),
    });
    expect(packs.some((p) => p.id === hidden.id)).toBe(false);
    const quick = await body<Listed>(call(env, '/library/catalog?game=quick'));
    expect([quick.packs.length, quick.more]).toEqual([1, false]);
    expect((await call(env, '/library/catalog')).status).toBe(400);
    expect((await call(env, '/library/catalog?game=unknown')).status).toBe(400);
  });

  it('caches anonymous non-search lists, bypasses search/credentialed lists, caches catalog even with credentials, and purges catalog on hide', async () => {
    const stored = new Map<string, Response>();
    const match = vi.fn(async (req: Request) => stored.get(req.url)?.clone());
    const put = vi.fn(async (req: Request, reply: Response) => {
      expect(req.headers.has('authorization')).toBe(false);
      expect(reply.headers.get('access-control-allow-origin')).toBeNull();
      stored.set(req.url, reply);
    });
    const del = vi.fn(async (req: Request) => stored.delete(req.url));
    vi.stubGlobal('caches', { default: { match, put, delete: del } });
    try {
      const env = fakeEnv({ LIBRARY_ADMIN: 'fake-admin-secret' });
      const pass = await passFor(env);
      const { id } = await body<{ id: string }>(publish(env, pass));

      // Non-search anonymous list is cached across origins.
      const ctx1 = fakeCtx();
      const first = await call(env, '/library/packs?game=dial&ignored=1', { ctx: ctx1 });
      await ctx1.settle();
      expect(first.headers.get('cache-control')).toBe('public, max-age=60');
      expect(first.headers.get('vary')).toBe('Origin, Authorization, X-Api-Key');
      expect((await body<Listed>(first)).packs[0].stars).toBe(0);

      await call(env, `/library/packs/${id}/star`, { method: 'POST', pass });

      const hit = await call(env, '/library/packs?page=01&game=dial', { headers: { origin: 'http://localhost:5173' } });
      expect(hit.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
      expect((await body<Listed>(hit)).packs[0]).toMatchObject({ stars: 0 });

      // Search queries (q non-empty) bypass edge cache.
      const search = await call(env, '/library/packs?q=road');
      expect(search.headers.get('cache-control')).toBe('no-store');
      expect((await body<Listed>(search)).packs[0]).toMatchObject({ stars: 1 });

      // Credentialed lists bypass edge cache.
      const auth = await call(env, '/library/packs?game=dial', { pass });
      expect(auth.headers.get('cache-control')).toBe('no-store');
      expect((await body<Listed>(auth)).packs[0]).toMatchObject({ stars: 1, starred: true });
      const invalid = await call(env, '/library/packs?game=dial', { headers: { 'x-api-key': 'fake-invalid' } });
      expect(invalid.headers.get('cache-control')).toBe('no-store');
      expect((await body<Listed>(invalid)).packs[0]).not.toHaveProperty('starred');
      expect(match).toHaveBeenCalledTimes(2);
      expect(put).toHaveBeenCalledTimes(1);

      // Catalog is unpersonalized and uses edge cache even when credentials are sent.
      const ctxCat = fakeCtx();
      const catalog = await call(env, '/library/catalog?game=dial', { ctx: ctxCat });
      await ctxCat.settle();
      expect(catalog.headers.get('cache-control')).toBe('public, max-age=60, s-maxage=300');
      expect((await body<Listed>(catalog)).packs[0].stars).toBe(1);
      expect(put).toHaveBeenCalledTimes(2);

      const authCatalog = await call(env, '/library/catalog?game=dial', { pass });
      expect(authCatalog.headers.get('cache-control')).toBe('public, max-age=60, s-maxage=300');
      expect((await body<Listed>(authCatalog)).packs[0].stars).toBe(1);
      // Served from this isolate's cache: no edge lookup.
      expect(match).toHaveBeenCalledTimes(3);
      expect(put).toHaveBeenCalledTimes(2);

      // Hiding a pack purges its game's canonical catalog entry from caches.default.
      const ctxHide = fakeCtx();
      const hidden = await call(env, `/library/packs/${id}/hide`, {
        method: 'POST', headers: { authorization: 'Bearer fake-admin-secret' },
        body: JSON.stringify({ hidden: true }), ctx: ctxHide,
      });
      await ctxHide.settle();
      expect(hidden.status).toBe(200);
      expect(await body(hidden)).toEqual({ game: 'dial' });
      expect(del).toHaveBeenCalledTimes(1);
      expect((del.mock.calls[0][0] as Request).url).toBe(`${W}/library/catalog?game=dial`);
      expect(stored.has(`${W}/library/catalog?game=dial`)).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reads through cache failures and requires a signing secret for authenticated library operations', async () => {
    vi.stubGlobal('caches', { default: {
      match: async () => { throw new Error('fake cache failure'); },
      put: async () => { throw new Error('fake cache failure'); },
    } });
    try {
      const env = fakeEnv({ ANTHROPIC_API_KEY: undefined, OPENAI_API_KEY: 'fake-openai' });
      expect((await call(env, '/library/catalog?game=dial')).status).toBe(200);
      expect((await call(env, '/library/packs')).status).toBe(200);
      expect((await call(env, '/library/packs', { pass: 'fake-pass' })).status).toBe(503);
      expect((await publish(env, 'fake-pass')).status).toBe(503);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('library rate limits', () => {
  it(`takes ${LIBRARY.starChangesPerSessionPerDay} star changes per pass per UTC day; a repeat vote and an unknown pack cost nothing`, async () => {
    await withLimits({ starChangesPerSessionPerDay: 2 }, async () => {
      const env = fakeEnv();
      const pass = await passFor(env);
      let now = Date.now();
      vi.spyOn(Date, 'now').mockImplementation(() => now);
      const { id } = await body<{ id: string }>(publish(env, pass));
      const star = (method: string, p = pass, which = id) => call(env, `/library/packs/${which}/star`, { method, pass: p });
      expect((await star('POST')).status).toBe(200);
      expect((await star('POST')).status).toBe(200); // the same vote again: free
      expect(await body(star('DELETE'))).toEqual({ stars: 0, starred: false });
      const refused = await star('POST');
      expect([refused.status, refused.headers.get('x-wizard-reason'), refused.headers.get('access-control-allow-origin')]).toEqual([429, 'library', SITE]);
      expect(Number(refused.headers.get('retry-after'))).toBe(Math.ceil(untilTomorrow(now)));
      expect((await body<{ error: { message: string } }>(refused)).error.message).toBe('This phone has changed enough stars for today.');
      // Still free past the cap: the same vote again, and a pack that is not there (404 first).
      expect(await body(star('DELETE'))).toEqual({ stars: 0, starred: false });
      expect((await star('POST', pass, 'AAAAAAAAAAAA')).status).toBe(404);
      // Another pass has its own allowance.
      expect(await body(star('POST', await passFor(env)))).toEqual({ stars: 1, starred: true });
      now += untilTomorrow(now) * 1000 + 1000;
      expect(await body(star('POST'))).toEqual({ stars: 2, starred: true });
    });
  });

  it(`takes ${LIBRARY.starChangesPerDay} star changes per UTC day from everyone together, and forgets older days`, async () => {
    await withLimits({ starChangesPerDay: 3 }, async () => {
      const sql = fakeSql();
      const env = fakeEnv({ LIBRARY: fakeLibrary(sql) });
      let now = Date.now();
      vi.spyOn(Date, 'now').mockImplementation(() => now);
      const { id } = await body<{ id: string }>(publish(env, await passFor(env)));
      for (let i = 0; i < 3; i++) expect((await call(env, `/library/packs/${id}/star`, { method: 'POST', pass: await passFor(env) })).status).toBe(200);
      const late = await passFor(env);
      const full = await call(env, `/library/packs/${id}/star`, { method: 'POST', pass: late });
      expect([full.status, full.headers.get('x-wizard-reason')]).toEqual([429, 'library']);
      expect((await body<{ error: { message: string } }>(full)).error.message).toBe('The library has taken enough stars for today.');
      expect(await body<Listed>(call(env, '/library/packs'))).toMatchObject({ packs: [{ stars: 3 }] });
      now += untilTomorrow(now) * 1000 + 1000;
      expect(await body(call(env, `/library/packs/${id}/star`, { method: 'POST', pass: late }))).toEqual({ stars: 4, starred: true });
      // Only today's counts are left.
      const days = sql.exec<{ day: string }>("SELECT DISTINCT day FROM quotas WHERE kind = 'star'").toArray();
      expect(days).toEqual([{ day: new Date(now).toISOString().slice(0, 10) }]);
    });
  });

  it(`takes ${LIBRARY.searchesPerAddressPerMinute} searches per address per minute; plain lists are not counted`, async () => {
    await withLimits({ searchesPerAddressPerMinute: 3 }, async () => {
      const env = fakeEnv();
      await publish(env, await passFor(env));
      let now = Date.now();
      vi.spyOn(Date, 'now').mockImplementation(() => now);
      for (let i = 0; i < 3; i++) expect(await names(env, '?q=road')).toEqual(['Road Trip']);
      const refused = await call(env, '/library/packs?q=road');
      expect([refused.status, refused.headers.get('x-wizard-reason'), refused.headers.get('retry-after')]).toEqual([429, 'library', '60']);
      expect((await body<{ error: { message: string } }>(refused)).error.message).toBe('Too many searches from here. Wait a minute, then try again.');
      // A list without q, with or without a pass, is never refused or counted.
      for (let i = 0; i < 5; i++) expect((await call(env, '/library/packs?sort=new')).status).toBe(200);
      ip++; // another address
      expect(await names(env, '?q=road')).toEqual(['Road Trip']);
      ip--;
      now += 60_001;
      expect(await names(env, '?q=road')).toEqual(['Road Trip']);
    });
  });

  it(`takes ${LIBRARY.searchesPerDay} searches per UTC day from everyone, counted across restarts`, async () => {
    await withLimits({ searchesPerDay: 5, searchFlushEvery: 2 }, async () => {
      const sql = fakeSql();
      const env = fakeEnv({ LIBRARY: fakeLibrary(sql) });
      await publish(env, await passFor(env));
      let now = Date.now();
      vi.spyOn(Date, 'now').mockImplementation(() => now);
      const search = () => { ip++; return call(env, '/library/packs?q=road'); };
      for (let i = 0; i < 4; i++) expect((await search()).status).toBe(200);
      // The object restarts: everyone's count (written every 2 searches) comes back from storage.
      env.LIBRARY = fakeLibrary(sql);
      expect((await search()).status).toBe(200);
      const full = await search();
      expect([full.status, full.headers.get('x-wizard-reason'), Number(full.headers.get('retry-after'))]).toEqual([429, 'library', Math.ceil(untilTomorrow(now))]);
      expect((await body<{ error: { message: string } }>(full)).error.message).toMatch(/enough searches for today/);
      expect((await call(env, '/library/packs')).status).toBe(200);
      now += untilTomorrow(now) * 1000 + 1000;
      expect((await search()).status).toBe(200);
    });
  });
});

describe('isolate read cache', () => {
  it('serves repeated public reads on *.workers.dev from the isolate, without the Library object or caches.default', async () => {
    const match = vi.fn(async () => undefined);
    const put = vi.fn(async () => {});
    const del = vi.fn(async () => true);
    vi.stubGlobal('caches', { default: { match, put, delete: del } });
    try {
      const inner = fakeLibrary();
      let hits = 0;
      const LIBRARY_NS = { idFromName: inner.idFromName, get: (id: unknown) => ({ fetch: (u: string, i?: RequestInit) => (hits++, inner.get(id).fetch(u, i)) }) };
      const env = fakeEnv({ LIBRARY: LIBRARY_NS, LIBRARY_ADMIN: 'fake-admin-secret' });
      const dev = 'https://party-wizard.example.workers.dev';
      const read = (path: string) => worker.fetch(new Request(dev + path, { headers: { origin: SITE } }), env, fakeCtx());
      const pass = await passFor(env);
      const { id } = await body<{ id: string }>(publish(env, pass));
      hits = 0;
      for (const path of ['/library/packs?game=dial', '/library/catalog?game=dial']) {
        const first = await read(path);
        expect([first.status, first.headers.get('access-control-allow-origin')]).toEqual([200, SITE]);
        expect(hits).toBeGreaterThan(0);
        const before = hits;
        for (let i = 0; i < 3; i++) {
          const again = await read(path);
          expect([again.status, again.headers.get('vary') !== null]).toEqual([200, true]);
          expect((await body<Listed>(again)).packs[0].stars).toBe(0);
        }
        expect(hits).toBe(before);
      }
      expect([match, put, del].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);

      // A star through this isolate clears it, so the next read is fresh.
      expect((await worker.fetch(new Request(`${dev}/library/packs/${id}/star`, { method: 'POST', headers: { origin: SITE, authorization: `Bearer ${pass}` } }), env, fakeCtx())).status).toBe(200);
      expect((await body<Listed>(read('/library/catalog?game=dial'))).packs[0].stars).toBe(1);
      // Hiding there clears it too, and never touches caches.default.
      const hide = await worker.fetch(new Request(`${dev}/library/packs/${id}/hide`, {
        method: 'POST', headers: { origin: SITE, authorization: 'Bearer fake-admin-secret' }, body: JSON.stringify({ hidden: true }),
      }), env, fakeCtx());
      expect(hide.status).toBe(200);
      expect((await body<Listed>(read('/library/catalog?game=dial'))).packs).toEqual([]);
      expect([match, put, del].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not refill the isolate from an edge lookup that began before a publish', async () => {
    const env = fakeEnv();
    const pass = await passFor(env);
    const started = Promise.withResolvers<void>();
    const edgeHit = Promise.withResolvers<Response>();
    const match = vi.fn<() => Promise<Response | undefined>>()
      .mockImplementationOnce(() => { started.resolve(); return edgeHit.promise; })
      .mockResolvedValue(undefined);
    vi.stubGlobal('caches', { default: { match, put: async () => {} } });
    try {
      const pending = names(env);
      await started.promise;
      expect((await publish(env, pass)).status).toBe(200);
      edgeHit.resolve(Response.json({ packs: [], more: false }));
      expect(await pending).toEqual([]);
      expect(await names(env)).toEqual(['Road Trip']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('serves an isolate entry for 30 seconds, and a publish clears it at once', async () => {
    const sql = fakeSql();
    const env = fakeEnv({ LIBRARY: fakeLibrary(sql) });
    const pass = await passFor(env);
    let now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    await publish(env, pass);
    expect(await names(env)).toEqual(['Road Trip']);
    // Changed behind this isolate's back (as by another isolate): its copy stands until it expires.
    sql.exec("UPDATE packs SET name = 'Renamed'");
    now += 29_000;
    expect(await names(env)).toEqual(['Road Trip']);
    now += 1_001;
    expect(await names(env)).toEqual(['Renamed']);
    await publish(env, pass, { localId: 'two', name: 'Second' });
    expect(await names(env)).toEqual(['Second', 'Renamed']);
  });
});
