<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { PackGameId } from '../app.config';
  import Popup from './Popup.svelte';
  import Button from './Button.svelte';
  import CommunityItems from './CommunityItems.svelte';
  import {
    failureWords,
    getPack,
    importLibraryPack,
    ownDescription,
    ownedIds,
    type Failure,
    type LibraryFull,
    type LibraryPack,
  } from '../lib/library';
  import { unitOf } from '../lib/packfile';
  import { sfx } from '../lib/sound';
  import { haptic } from '../lib/haptics';

  // Inline preview dialog for a pack in CommunityPreviewStrip: loads its full items on open,
  // shows sample contents with CommunityItems, and lets the player "+ Get & tick" in one tap.
  let {
    game,
    summary,
    owned = false,
    onadded,
    onclose,
  }: {
    game: PackGameId;
    summary: LibraryPack;
    owned?: boolean;
    /** After "+ Get & tick": the parent adds the imported pack(s) to the picks. */
    onadded: (ids: string[]) => void;
    onclose: () => void;
  } = $props();

  let pack = $state.raw<LibraryFull | null>(null);
  let failure = $state<Failure | null>(null);
  let loading = $state(true);
  let importing = $state(false);
  let importError = $state('');
  let addedHere = $state(false);
  let ctrl: AbortController | null = null;

  const title = $derived(pack?.name ?? summary.name);
  const blurb = $derived(ownDescription(pack?.blurb ?? summary.blurb));
  const count = $derived(pack ? pack.count : summary.count);
  const stars = $derived(pack ? pack.stars : summary.stars);
  const username = $derived(pack?.username ?? summary.username);
  const unusable = $derived(!!pack?.ready && 'error' in pack.ready);
  const alreadyOwned = $derived(owned || addedHere || ownedIds(game).has(summary.id));

  function load(g = game, id = summary.id) {
    ctrl?.abort();
    const ac = new AbortController();
    ctrl = ac;
    pack = null;
    failure = null;
    importError = '';
    loading = true;
    void getPack(g, id, ac.signal).then((res) => {
      if (ac.signal.aborted) return;
      loading = false;
      if (res.ok) pack = res.pack;
      else failure = res.reason;
    });
  }

  $effect(() => {
    const g = game;
    const id = summary.id;
    load(g, id);
    return () => ctrl?.abort();
  });

  onDestroy(() => ctrl?.abort());

  function add() {
    if (!pack || importing || alreadyOwned || unusable || ownedIds(game).has(pack.id)) return;
    importing = true;
    importError = '';
    try {
      const saved = importLibraryPack(game, pack);
      if ('error' in saved) {
        importError = saved.error;
        return;
      }
      addedHere = true;
      sfx.correct();
      haptic.correct();
      onadded(saved.saved.map((x) => x.id));
      onclose();
    } finally {
      importing = false;
    }
  }
</script>

<Popup {title} {onclose} wide>
  <div class="about">
    {#if blurb}<p class="blurb">{blurb}</p>{/if}
    <p class="meta">
      {count} {unitOf(game, count)}{#if stars} · ★ {stars}{/if}{#if username} · by {username}{/if}
    </p>
    {#if pack?.leftOut}
      <p class="note">{pack.leftOut} more left out: already in the built-in packs, or not usable in this game.</p>
    {/if}
  </div>

  {#if loading}
    <p class="state" role="status">Loading pack preview…</p>
  {:else if failure}
    <div class="state" role="alert">
      <p>{failureWords(failure)}</p>
      {#if failure !== 'missing'}
        <Button size="sm" variant="secondary" onclick={() => load()}>Try again</Button>
      {/if}
    </div>
  {:else if pack}
    {#if pack.ready && 'error' in pack.ready}
      <p class="state">{pack.ready.error}</p>
    {:else}
      <div class="items">
        <CommunityItems {game} items={pack.items} extra={pack.extra} />
      </div>
    {/if}
  {/if}

  {#snippet footer()}
    {#if importError}<p class="bad" role="alert">{importError}</p>{/if}
    <div class="actions">
      {#if alreadyOwned}
        <Button size="md" variant="secondary" disabled>✓ Already in your packs</Button>
      {:else}
        <Button
          size="md"
          disabled={!pack || loading || importing || unusable}
          onclick={add}
          tip="Adds this Community pack to your device and ticks it"
        >
          {importing ? 'Adding…' : '+ Get & tick'}
        </Button>
      {/if}
      <Button size="sm" variant="secondary" onclick={onclose}>Close</Button>
    </div>
  {/snippet}
</Popup>

<style>
  .about { display: flex; flex-direction: column; gap: 4px; margin-bottom: var(--s-3); }
  .about p { margin: 0; }
  .blurb { color: var(--text-dim); font-size: 0.9rem; line-height: 1.3; overflow-wrap: anywhere; }
  .meta { color: var(--text-faint); font-size: 0.85rem; font-weight: 700; }
  .note { color: var(--text-faint); font-size: 0.82rem; line-height: 1.3; }
  .state { display: flex; flex-direction: column; align-items: flex-start; gap: var(--s-2); margin: var(--s-2) 0; color: var(--text-dim); font-size: 0.9rem; }
  .state p { margin: 0; }
  .items { margin-top: var(--s-1); }
  .bad { margin: 0 0 var(--s-2); color: var(--bad-ink); font-weight: 600; font-size: 0.86rem; }
  .actions { display: flex; align-items: stretch; gap: var(--s-2); }
</style>
