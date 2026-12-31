// Cross-cutting architectural contract tests:
// - Every game in GAMES (src/app.config.ts) has a complete entry in src/lib/registry.ts (and vice versa).
// - Every game has lazy loadGame + loadGuide loaders backed by real files on disk, without eager imports.
// - Every game's accent CSS token is defined for both dark and light schemes in src/styles/tokens.css.
// - Local photo albums (src/lib/pictures/albums.svelte.ts) are NEVER imported by library, packfile, or packExport.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GAMES, type GameId } from '../app.config';
import { reach } from '../test/importGraph';
import {
  CARD_ROOM_GAMES,
  DUET_GAMES,
  FULL_ROOM_GAMES,
  NO_PACKS,
  PACK_BORROWS,
  PACK_GAME_IDS,
  REGISTRY,
  type GameTopology,
  type PackMode,
} from './registry';

const root = new URL('../../', import.meta.url);
const VALID_TOPOLOGIES = new Set<GameTopology>(['one-phone', 'room', 'card-room', 'duet', 'arcade']);
const VALID_PACK_MODES = new Set<PackMode>(['own', 'forehead', 'none']);

describe('game registry contracts', () => {
  it('has an exact 1-to-1 match between GAMES and REGISTRY', () => {
    const configIds = GAMES.map((g) => g.id).sort();
    const registryIds = (Object.keys(REGISTRY) as GameId[]).sort();
    expect(registryIds).toEqual(configIds);
    expect(registryIds.length).toBe(29);
  });

  it('gives every game valid topology, pack mode, and lazy loadGame/loadGuide loaders backed by files on disk', () => {
    for (const g of GAMES) {
      const entry = REGISTRY[g.id];
      expect(VALID_TOPOLOGIES.has(entry.topology), `${g.id} topology`).toBe(true);
      expect(VALID_PACK_MODES.has(entry.packs), `${g.id} packs`).toBe(true);
      expect(typeof entry.loadGame, `${g.id} loadGame`).toBe('function');
      expect(typeof entry.loadGuide, `${g.id} loadGuide`).toBe('function');
      expect(existsSync(new URL(`src/games/${g.id}/Game.svelte`, root)), `src/games/${g.id}/Game.svelte`).toBe(true);
      expect(existsSync(new URL(`src/components/guide/${g.id}.svelte`, root)), `src/components/guide/${g.id}.svelte`).toBe(true);
    }
  });

  it('derives consistent room, card-room, duet, and pack subsets', () => {
    expect(FULL_ROOM_GAMES).toHaveLength(15);
    expect(CARD_ROOM_GAMES).toHaveLength(5);
    expect(DUET_GAMES).toHaveLength(3);
    for (const id of CARD_ROOM_GAMES) expect(FULL_ROOM_GAMES).toContain(id);
    for (const id of DUET_GAMES) expect(FULL_ROOM_GAMES).not.toContain(id);
    for (const id of PACK_GAME_IDS) expect(NO_PACKS).not.toContain(id);
    expect(PACK_BORROWS).toEqual({ odd: 'forehead' });
  });

  it('keeps src/lib/registry.ts strictly lazy (no eager game, guide, pack, or content-barrel imports)', () => {
    const graph = reach('src/lib/registry.ts');
    const forbidden = [...graph].filter(
      (f) =>
        f === 'src/lib/content.ts' ||
        f.startsWith('src/games/') ||
        f.startsWith('src/components/guide/') ||
        f.startsWith('src/lib/packs/'),
    );
    expect(forbidden).toEqual([]);
  });
});

describe('design token contracts', () => {
  it('defines every game accent CSS custom property in both dark and light schemes in tokens.css', () => {
    const css = readFileSync(new URL('src/styles/tokens.css', root), 'utf8');
    const [darkBlock, lightBlock = ''] = css.split(":root[data-theme='light']");
    expect(lightBlock.length).toBeGreaterThan(0);

    for (const g of GAMES) {
      const m = /^var\((--c-[a-z0-9-]+)\)$/.exec(g.accent);
      expect(m, `${g.id} accent "${g.accent}" must use var(--c-*)`).toBeTruthy();
      const token = m![1];
      expect(darkBlock, `${g.id} dark token ${token}`).toMatch(new RegExp(`${token}\\s*:`));
      expect(lightBlock, `${g.id} light token ${token}`).toMatch(new RegExp(`${token}\\s*:`));
    }
  });
});

describe('photo album privacy contracts', () => {
  it.each(['src/lib/library.ts', 'src/lib/packfile.ts', 'src/lib/packExport.ts'])(
    '%s never imports or reaches src/lib/pictures/albums.svelte.ts',
    (entry) => {
      const graph = reach(entry);
      expect(graph.has('src/lib/pictures/albums.svelte.ts')).toBe(false);
      // Also guard against dynamic import('...pictures/albums...') anywhere along the reachable graph.
      for (const file of graph) {
        if (!file.startsWith('src/')) continue;
        const src = readFileSync(new URL(file, root), 'utf8');
        expect(src, `${entry} -> ${file} must not reference pictures/albums`).not.toMatch(/pictures\/albums/);
      }
    },
  );
});
