<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { PackGameId } from '../app.config';
  import Button from './Button.svelte';
  import CommunityPreviewModal from './CommunityPreviewModal.svelte';
  import { communityGames } from '../lib/communityView';
  import { cachedListing, keepListing, listingKey, withPage } from '../lib/communityCache';
  import { isSkipped } from '../lib/communityMarks.svelte';
  import { getPack, importLibraryPack, listPacks, ownedIds, type LibraryPack } from '../lib/library';
  import { unitOf } from '../lib/packfile';
  import { go } from '../lib/router.svelte';
  import { sfx } from '../lib/sound';
  import { haptic } from '../lib/haptics';

  // Inline Community pack previews inside a game's pack picker: shows up to 3 unowned, unskipped
  // popular packs from the Community library with a one-tap "+ Get" button and a link to browse all.
  // Fails silently when offline or when Community is not configured.
  let { game, onimported, onbrowse, ownedKey = '' }: {
    game: PackGameId;
    /** After "+ Get": the parent adds the new pack to the picks (keeping those already ticked). */
    onimported: (ids: string[]) => void;
    /** "Browse all": the parent opens Community over its pack list; without it, the Community page. */
    onbrowse?: () => void;
    /** Changes whenever the parent's packs change (imported or deleted elsewhere), so owned packs drop out. */
    ownedKey?: string;
  } = $props();

  const MAX_SHOWN = 3;
  const enabled = $derived(communityGames().includes(game));
  let packs = $state.raw<LibraryPack[]>([]);
  let busyId = $state<string | null>(null);
  let error = $state('');
  let ownedBump = $state(0);
  let previewing = $state.raw<LibraryPack | null>(null);
  let ctrl: AbortController | null = null;

  const owned = $derived.by(() => { void ownedBump; void ownedKey; return ownedIds(game); });
  const visible = $derived(
    packs.filter((p) => !owned.has(p.id) && !isSkipped(game, p.id)).slice(0, MAX_SHOWN),
  );

  $effect(() => {
    const g = game;
    previewing = null;
    if (!communityGames().includes(g)) { packs = []; return; }
    // The strip shows no star marks, so it asks without the pass: the server then answers from its
    // shared edge cache. Community's own (personalized) list is reused when already loaded, but the
    // strip keeps its unpersonalized list under a key of its own so it never replaces that one.
    const publicKey = JSON.stringify([g, '', 'stars', 'public']);
    const cached = cachedListing(listingKey(g, '', 'stars')) ?? cachedListing(publicKey);
    if (cached) {
      packs = cached.packs;
      return;
    }
    ctrl?.abort();
    const ac = new AbortController();
    ctrl = ac;
    void listPacks(g, { sort: 'stars', signal: ac.signal, pass: false }).then((res) => {
      if (ac.signal.aborted || !res.ok) return;
      const next = withPage(null, res);
      keepListing(publicKey, next);
      packs = next.packs;
    });
    return () => ac.abort();
  });

  onDestroy(() => ctrl?.abort());

  async function grab(p: LibraryPack) {
    if (busyId) return;
    busyId = p.id;
    error = '';
    try {
      const res = await getPack(game, p.id);
      if (!res.ok) {
        error = 'Could not download that pack right now.';
        return;
      }
      if (ownedIds(game).has(p.id)) {
        ownedBump++;
        return;
      }
      const saved = importLibraryPack(game, res.pack);
      if ('error' in saved) {
        error = saved.error;
        return;
      }
      ownedBump++;
      sfx.correct();
      haptic.correct();
      onimported(saved.saved.map((x) => x.id));
    } finally {
      busyId = null;
    }
  }

  function openPreview(p: LibraryPack) {
    if (busyId) return;
    sfx.tap();
    haptic.light();
    previewing = p;
  }

  function addedFromModal(ids: string[]) {
    ownedBump++;
    onimported(ids);
  }

  function browseAll() {
    sfx.tap();
    if (onbrowse) onbrowse();
    else go('/community/' + encodeURIComponent(game));
  }
</script>

{#if enabled && (visible.length || error)}
  <section class="comm" aria-label="Community packs">
    <div class="head">
      <h4>🌍 From the Community</h4>
      <button type="button" class="all" onclick={browseAll}>Browse all →</button>
    </div>
    {#if error}<p class="bad" role="alert">{error}</p>{/if}
    {#if visible.length}
    <ul class="list">
      {#each visible as p (p.id)}
        <li class="row">
          <button type="button" class="info" onclick={() => openPreview(p)} aria-label="Preview {p.name}">
            <span class="title">{p.name}</span>
            {#if p.blurb}<span class="blurb">{p.blurb}</span>{/if}
            <span class="meta">
              {p.count} {unitOf(game, p.count)}{#if p.stars} · ★ {p.stars}{/if}{#if p.username} · by {p.username}{/if}
            </span>
          </button>
          <Button size="sm" variant="secondary" disabled={busyId !== null} onclick={() => grab(p)} tip="Adds this Community pack to your device and picks it too">
            {busyId === p.id ? 'Adding…' : '+ Get'}
          </Button>
        </li>
      {/each}
    </ul>
    {/if}
  </section>
{/if}

{#if previewing}
  <CommunityPreviewModal
    {game}
    summary={previewing}
    owned={owned.has(previewing.id)}
    onadded={addedFromModal}
    onclose={() => (previewing = null)}
  />
{/if}

<style>
  .comm {
    margin-top: var(--s-4); padding: var(--s-3); border-radius: var(--r-md);
    background: var(--bg-sunk); border: 1.5px solid var(--line);
    display: flex; flex-direction: column; gap: var(--s-2);
  }
  .head { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); }
  h4 {
    margin: 0; font-family: var(--font-body); font-size: 0.82rem; font-weight: 800;
    text-transform: uppercase; letter-spacing: 0.07em; color: var(--text-dim);
  }
  .all {
    border: 0; background: none; padding: 0 var(--s-2); min-height: var(--tap-min); min-width: var(--tap-min);
    color: var(--accent); font-weight: 700; font-size: 0.86rem; white-space: nowrap;
  }
  .bad { margin: 0; color: var(--bad-ink); font-weight: 600; font-size: 0.86rem; }
  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s-2); }
  .row {
    display: flex; align-items: center; justify-content: space-between; gap: var(--s-2);
    padding: var(--s-2) var(--s-3); border-radius: var(--r-sm); background: var(--surface); border: 1px solid var(--line);
  }
  .info {
    flex: 1; min-width: 0; border: 0; padding: var(--s-1) 0; background: transparent; color: inherit;
    text-align: left; display: flex; flex-direction: column; gap: 2px; border-radius: var(--r-sm);
    transition: opacity var(--dur-fast) ease;
  }
  .info:active { opacity: 0.72; }
  .title { font-family: var(--font-display); font-weight: 800; font-size: 1rem; line-height: 1.2; overflow-wrap: anywhere; }
  .blurb { color: var(--text-dim); font-size: 0.84rem; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta { color: var(--text-faint); font-size: 0.8rem; font-weight: 700; }
</style>
