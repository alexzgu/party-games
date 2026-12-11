#!/usr/bin/env node
// Backs up the Community library: follows GET /library/export page by page (each page's `next`
// cursor) until `next` is null, and writes one JSON file to stdout:
//   {"exportedAt": "<ISO time>", "base": "<server>", "packs": [...]}
// The default export is public (no hidden packs or owners). With --admin, the script reads
// LIBRARY_ADMIN from the environment and backs up both tables, including private metadata.
//
//   node worker/scripts/library-backup.mjs https://<the server's address> > partybox-library.json
// (or set WIZARD_SERVER instead of the argument). Needs Node 18 or later (global fetch).
//
// A network error or a 5xx is tried again up to 3 times, waiting longer each time. It stops with
// exit code 1, writing nothing to stdout, on a 4xx, a page that is not the export's shape, a
// pack without an id or an items list, a cursor it has seen before (so it never loops), or
// retries used up.

const RETRIES = 3;
/** Pages at most: 16 packs a page, so far beyond any library this server keeps. */
const MAX_PAGES = 100_000;

class Fatal extends Error {}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The page's JSON, trying again on network errors and 5xx answers. */
async function fetchPage(url, { fetchImpl, sleep, log, adminToken }) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetchImpl(url, {
        headers: { accept: 'application/json', ...(adminToken ? { authorization: `Bearer ${adminToken}` } : {}) },
        ...(adminToken ? { redirect: 'manual' } : {}),
      });
    } catch (e) {
      if (attempt >= RETRIES) throw new Fatal(`${url}: ${e?.message ?? e} (gave up after ${RETRIES} retries)`);
      log(`${url}: ${e?.message ?? e}; retrying`);
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    if (res.status >= 500) {
      if (attempt >= RETRIES) throw new Fatal(`${url}: HTTP ${res.status} (gave up after ${RETRIES} retries)`);
      log(`${url}: HTTP ${res.status}; retrying`);
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    if (!res.ok) throw new Fatal(`${url}: HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
    try {
      return await res.json();
    } catch {
      throw new Fatal(`${url}: the answer is not JSON`);
    }
  }
}

/** Walk one export or dump without printing a partial backup on failure. */
async function allRows(endpoint, table, options) {
  const rows = [];
  const seen = new Set();
  let after = null;
  for (let n = 0; n < MAX_PAGES; n++) {
    const url = after === null ? endpoint : `${endpoint}${table ? '&' : '?'}after=${encodeURIComponent(after)}`;
    const page = await fetchPage(url, options);
    const batch = table ? page?.rows : page?.packs;
    if (!Array.isArray(batch) || (table && page.table !== table) ||
        !(page.next === null || (typeof page.next === 'string' && page.next))) {
      throw new Fatal(`${url}: not a valid ${table ? 'dump' : 'export'} page`);
    }
    for (const row of batch) {
      const valid = table === 'stars'
        ? row && typeof row.pack_id === 'string' && row.pack_id && typeof row.who === 'string' && row.who
        : row && typeof row.id === 'string' && row.id && (table ? typeof row.items === 'string' : Array.isArray(row.items));
      if (!valid) throw new Fatal(`${url}: invalid ${table === 'stars' ? 'star' : 'pack'} row`);
      rows.push(row);
    }
    if (page.next === null) return rows;
    if (seen.has(page.next)) throw new Fatal(`${url}: the cursor ${page.next} came back again`);
    seen.add(page.next);
    after = page.next;
  }
  throw new Fatal(`More than ${MAX_PAGES} pages`);
}

/** Every public pack, or both raw tables when the CLI requests an admin dump. */
export async function backup(base, { fetchImpl = fetch, sleep = wait, log = (m) => console.error(m), admin = false } = {}) {
  const adminToken = admin ? process.env.LIBRARY_ADMIN?.trim() : undefined;
  if (admin && !adminToken) throw new Fatal('--admin requires the LIBRARY_ADMIN environment variable.');
  const root = String(base).replace(/\/+$/, '');
  if (!/^https?:\/\/[^/]+/.test(root)) throw new Fatal('Give the server address, like https://example.workers.dev');
  if (admin && new URL(root).protocol !== 'https:') throw new Fatal('--admin requires an HTTPS server address.');
  const options = { fetchImpl, sleep, log, adminToken };
  if (!admin) return allRows(`${root}/library/export`, null, options);
  const endpoint = `${root}/library/admin/dump?table=`;
  const packs = await allRows(`${endpoint}packs`, 'packs', options);
  const stars = await allRows(`${endpoint}stars`, 'stars', options);
  return { admin: true, packs, stars };
}

const isMain = import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('library-backup.mjs');
if (isMain) {
  const args = process.argv.slice(2);
  const admin = args.includes('--admin');
  const addresses = args.filter((arg) => arg !== '--admin');
  try {
    if (addresses.length > 1 || addresses.some((arg) => arg.startsWith('-'))) throw new Fatal('Usage: library-backup.mjs [--admin] [server address]');
    const base = addresses[0] || process.env.WIZARD_SERVER || '';
    const result = await backup(base, { admin });
    const data = Array.isArray(result) ? { packs: result } : result;
    process.stdout.write(`${JSON.stringify({ exportedAt: new Date().toISOString(), base: base.replace(/\/+$/, ''), ...data })}\n`);
    console.error(`Backed up ${data.packs.length} packs${admin ? ` and ${data.stars.length} stars` : ''}.`);
  } catch (e) {
    console.error(e instanceof Fatal ? e.message : e);
    process.exit(1);
  }
}
