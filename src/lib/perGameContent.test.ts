import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import index from 'virtual:builtin-index';
import { describe, expect, it } from 'vitest';
import { reach } from '../test/importGraph';
import './content';
import { builtinsNow } from './packs/builtins';

const root = new URL('../../', import.meta.url);
const SHARED_PACKS = new Set(['builtins', 'customStore', 'stores']);
const NO_PACKS = new Set(['big2', 'fish', 'holdem', 'spoons', 'eights', 'reveal', 'who', 'raid', 'snake', 'cross', 'copycat', 'sweet', 'pong', 'solitaire']);
const BORROWS: Record<string, string> = { odd: 'forehead' };

const gamePack = (file: string) => /^src\/lib\/packs\/(\w+)\.ts$/.exec(file)?.[1];
const perGame = (file: string) => { const g = gamePack(file); return !!g && !SHARED_PACKS.has(g); };
const packGames = readdirSync(new URL('src/lib/packs/', root)).map((f) => gamePack(`src/lib/packs/${f}`)).filter((g): g is string => !!g && !SHARED_PACKS.has(g));
const games = readdirSync(new URL('src/games/', root)).filter((g) => existsSync(new URL(`src/games/${g}/Game.svelte`, root)));

describe('per-game content split', () => {
  it.each(games)('%s reaches only its own pack module, never the content barrel', (g) => {
    const graph = reach(`src/games/${g}/Game.svelte`);
    expect(graph.has('src/lib/content.ts')).toBe(false);
    const own = NO_PACKS.has(g) ? undefined : `src/lib/packs/${BORROWS[g] ?? g}.ts`;
    expect([...graph].filter((file) => perGame(file) && file !== own)).toEqual([]);
  });

  it('knows every game as a pack game, a borrower or a game without packs', () => {
    expect(games.filter((g) => !NO_PACKS.has(g) && !packGames.includes(BORROWS[g] ?? g))).toEqual([]);
  });

  it.each([
    'src/lib/packTransfer.ts', 'src/lib/packExport.ts', 'src/components/PackImportModal.svelte', 'src/components/PackExportMenu.svelte',
    'src/lib/packfile.ts', 'src/lib/library.ts', 'src/lib/privateText.ts', 'src/lib/remake.ts', 'src/lib/packList.ts',
    'src/lib/shareWait.ts', 'src/lib/shareChoice.svelte.ts', 'src/components/PackList.svelte', 'src/components/SharePack.svelte',
    'src/components/CommunityPreviewStrip.svelte', 'src/components/Community.svelte', 'src/components/PickNext.svelte',
    'src/pages/CommunityPage.svelte',
  ])('%s stays off the barrel and every per-game pack', (file) => {
    expect([...reach(file)].filter((f) => f === 'src/lib/content.ts' || perGame(f))).toEqual([]);
  });

  it('leaves the content barrel to tests', () => {
    const importers = readdirSync(new URL('src/', root), { recursive: true }).map(String)
      .filter((f) => /\.(ts|svelte)$/.test(f) && !/\.test[.-]/.test(f))
      .filter((f) => [...readFileSync(new URL(`src/${f}`, root), 'utf8').matchAll(/\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)]
        .some(([, spec]) => spec.startsWith('.') && posix.join('src', posix.dirname(f), spec).replace(/\.ts$/, '') === 'src/lib/content'));
    expect(importers).toEqual([]);
  });

  it('keeps virtual:builtin-index in step with the built-in packs', () => {
    const pairs = (list: readonly (readonly [string, string])[]) => list.map((p) => JSON.stringify(p)).sort();
    expect(Object.keys(index).sort()).toEqual([...packGames].sort());
    for (const [game, entries] of Object.entries(index)) {
      const shipped = builtinsNow<{ id: string; name: string }>(game).map((p) => [p.id, p.name] as const);
      expect(pairs(shipped), game).toEqual(pairs(entries));
    }
  });
});
