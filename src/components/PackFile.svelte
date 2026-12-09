<script lang="ts" module>
  import { forgetListings } from '../lib/communityCache';
  import { back, go, route } from '../lib/router.svelte';

  /** Opens Community over the current page (`?community=1`), so Back and imports stay here; `q` starts a search there. */
  export function openCommunityOverlay(q = '') {
    const params = new URLSearchParams(route.params);
    params.set('community', '1');
    if (q.trim()) params.set('cq', q.trim().slice(0, 100));
    forgetListings(); // opened anew: fresh lists
    go(`${route.path}?${params}`);
  }
</script>

<script lang="ts">
  // The row at the end of a game's pack list: one tap each to ✨ Make (the game's make page) and
  // 🌍 Community, then a compact "⋯" menu holding Import file and Export my packs. It sits under
  // the pack list, which scrolls above it, just over the start bar (components/PackList.svelte).
  // Import reads a pack file and saves each pack in it as the player's own (never over a pack
  // already here); export sends every pack made or edited on this phone in one file. Text from a
  // file is only ever shown as text. For a game in the Community library (library.ts) Community
  // opens the Community packs over the page, at the same address plus `?community=1`, so Back
  // closes them (a preview there is a step of its own, so Back from it returns to the list,
  // scrolled as it was); a pack imported there goes through `onimported` like one from a file,
  // and Community closes whole. PackList opens the same overlay with `openCommunityOverlay`.
  import type { PackGameId } from '../app.config';
  import Button from './Button.svelte';
  import Community from './Community.svelte';
  import MenuButton, { type MenuItem } from './MenuButton.svelte';
  import { HEAD_BYTES, importMessage, importPacks, MAX_FILE_BYTES, PACK_FILE_ACCEPT, packFile, savedPacks, tooBigMessage, type ImportResult } from '../lib/packfile';
  import { libraryOn } from '../lib/library';
  import { readView, withoutCommunity } from '../lib/communityView';
  import { shareOrDownload } from '../lib/share';

  let { game, onmake, onimported }: { game: PackGameId; /** ✨ Make; left out when the page makes no packs. */ onmake?: () => void; onimported?: (ids: string[]) => void } = $props();

  let input: HTMLInputElement | undefined = $state();
  // svelte-ignore state_referenced_locally
  let mine = $state(savedPacks(game).length);
  let status = $state('');
  let failed = $state(false);
  let menuOpen = $state(false);

  const say = (msg: string, bad = false) => { status = msg; failed = bad; };

  async function chosen(e: Event & { currentTarget: HTMLInputElement }) {
    const f = e.currentTarget.files?.[0];
    e.currentTarget.value = ''; // the same file can be picked again
    if (!f) return;
    if (f.size > MAX_FILE_BYTES) return say(tooBigMessage(await f.slice(0, HEAD_BYTES).text().catch(() => '')), true);
    let content: string;
    try { content = await f.text(); } catch { return say('That file could not be read.', true); }
    const r = importPacks(game, content);
    if ('error' in r) return say(r.error, true);
    say(importMessage(game, r));
    mine = savedPacks(game).length;
    onimported?.(r.saved.map((p) => p.id));
  }

  const community = $derived(libraryOn(game));
  const browsing = $derived(community && route.params.get('community') === '1');
  const openCommunity = () => openCommunityOverlay();

  /** Back to the pack list; from a preview, past the Community list too. */
  const closeCommunity = () => back(withoutCommunity(route.path, route.params), readView(route.params).pack ? 2 : 1);

  function fromCommunity(r: Exclude<ImportResult, { error: string }>) {
    say(importMessage(game, r));
    mine = savedPacks(game).length;
    onimported?.(r.saved.map((p) => p.id));
    closeCommunity();
  }

  async function exportMine() {
    const packs = savedPacks(game);
    if (!packs.length) return;
    const file = packFile(game, packs);
    say((await shareOrDownload(file)) === 'saved' ? `Saved ${file.name}` : '');
  }

  const more: MenuItem[] = $derived([
    { icon: '📂', label: 'Import file', name: 'Import packs from a file', tip: 'Adds the packs in a file you saved or were sent', onselect: () => input?.click() },
    ...(mine > 0 ? [{ icon: '📤', label: 'Export my packs', name: 'Export my packs to a file', tip: 'Saves or sends all packs you made or edited, in one file', onselect: () => void exportMine() }] : []),
  ]);
</script>

<div class="packfile" class:open={menuOpen}>
  <div class="row">
    {#if onmake}<Button variant="secondary" size="sm" onclick={onmake} tip="Make a pack yourself or with Fizzwick">✨ Make</Button>{/if}
    {#if community}<Button variant="secondary" size="sm" label="Community packs" onclick={openCommunity} tip="Browse packs other people shared and add them here">🌍 Community</Button>{/if}
    <span class="more"><MenuButton label="More pack actions" items={more} bind:open={menuOpen} tip={mine > 0 ? 'Import a pack file or export your packs' : 'Import a pack file'}>⋯</MenuButton></span>
  </div>
  <input bind:this={input} type="file" accept={PACK_FILE_ACCEPT} hidden onchange={chosen} aria-label="Pack file to import" />
  <p class="status" class:failed role="status">{status}</p>
</div>

{#if browsing}
  <div class="layer" data-keep-scroll="community"><Community {game} onclose={closeCommunity} onimport={fromCommunity} {onmake} /></div>
{/if}

<style>
  /* Relative so its open menu can rise over the page's pinned bars. */
  .packfile { position: relative; display: flex; flex-direction: column; gap: var(--s-2); padding: var(--s-2) 0; }
  /* Over the page's pinned bars while its menu is open, so a tap anywhere outside closes it. */
  .packfile.open { z-index: var(--z-raised); }
  .row { display: flex; gap: var(--s-2); }
  .row > :global(*) { flex: 1 1 0; }
  /* The "⋯" menu stays compact beside the two main buttons. */
  .row > .more { flex: none; min-width: var(--tap-min); display: flex; }
  .more > :global(*) { flex: 1; }
  /* At the row's right end, its menu grows leftward so it stays on screen. */
  .more :global(.menu) { left: auto; right: 0; }
  .status { margin: 0; color: var(--text-dim); font-size: 0.9rem; line-height: 1.3; overflow-wrap: anywhere; }
  .status:empty { display: none; }
  .failed { color: var(--bad-ink); font-weight: 600; }
  .layer { position: fixed; inset: 0; z-index: var(--z-overlay); overflow-y: auto; overscroll-behavior: contain; background: var(--bg); }
</style>
