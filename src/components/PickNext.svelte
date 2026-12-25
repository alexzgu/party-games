<script lang="ts">
  import { onDestroy } from 'svelte';
  import { gameName, type PackGameId } from '../app.config';
  import { hasKey, streamLines } from '../lib/claude';
  import type { HistoryEntry } from '../lib/history';
  import { failureWords, getPack, importLibraryPack, ownedIds, type LibraryPack } from '../lib/library';
  import { cachedListing, keepListing } from '../lib/communityCache';
  import { forYouKey, loadForYou } from '../lib/communityForYou';
  import { isSkipped } from '../lib/communityMarks.svelte';
  import { leaning } from '../lib/communityRank';
  import { ownPack } from '../lib/packfile';
  import type { PackEntry } from '../lib/packList';
  import {
    buildRecommendPrompt, COMMUNITY_LIMIT, LOCAL_LIMIT, localRecommendations, parseRecommendLine,
    playsFor, recentPackCounts, type Recommendation,
  } from '../lib/recommend';
  import Popup from './Popup.svelte';

  let { game, entries, selected, past, ontick, onget, onmake, onclose }: {
    game: PackGameId;
    entries: readonly PackEntry[];
    selected: readonly string[];
    past: readonly HistoryEntry[];
    ontick: (id: string) => void;
    onget: (id: string) => void;
    onmake?: () => void;
    onclose: () => void;
  } = $props();

  const chips = ['Something fresh', 'Different vibe', 'Crowd pleaser'];
  const configured = $derived(hasKey());
  const counts = $derived(recentPackCounts(game, past));
  const byId = $derived(new Map(entries.map((pack) => [pack.id, pack])));
  let prompt = $state('');
  let offset = $state(0);
  let promptEl = $state<HTMLTextAreaElement | null>(null);

  function growPrompt() {
    if (!promptEl) return;
    promptEl.style.height = 'auto';
    promptEl.style.height = `${Math.min(promptEl.scrollHeight, 168)}px`;
  }

  $effect(() => {
    void prompt;
    growPrompt();
  });
  const ranked = $derived(localRecommendations(game, entries, past, prompt, entries.length));
  const offline = $derived.by(() => {
    const fresh = ranked.filter((p) => !playsFor(byId.get(p.id)!, counts));
    // Cycle the unplayed packs first. Only cycle played packs if fewer than three unplayed ones fit.
    const rotate = <T,>(items: T[], step: number) => {
      const cut = items.length ? step % items.length : 0;
      return [...items.slice(cut), ...items.slice(0, cut)];
    };
    const played = ranked.filter((p) => !fresh.includes(p));
    const step = offset;
    return offset ? [...rotate(fresh, step), ...rotate(played, offset)].slice(0, 3) : ranked.slice(0, 3);
  });
  let results = $state<Recommendation[]>([]);
  let catalog = $state<LibraryPack[]>([]);
  let got = $state<Record<string, string>>({});
  let asking = $state(false);
  let getting = $state<string | null>(null);
  let message = $state('');
  const lifecycle = new AbortController();
  onDestroy(() => lifecycle.abort());

  function recommendationKey(pick: Recommendation) {
    return pick.kind === 'conjure' ? `conjure:${pick.topic.toLowerCase()}` : `${pick.kind}:${pick.id}`;
  }

  async function ask() {
    if (!hasKey() || asking || getting) return;
    asking = true;
    message = '';
    results = [];
    const request = prompt;
    const signal = lifecycle.signal;
    try {
      let listing = cachedListing(forYouKey(game));
      if (!listing) {
        const r = await loadForYou(game, signal);
        if (signal.aborted) return;
        if (r.ok) keepListing(forYouKey(game), (listing = r.listing));
      }
      const owned = ownedIds(game);
      // Only packs new to this phone: none it has, skips or mostly has, and one of several near-copies.
      const fresh = (listing?.packs ?? []).filter((p) => !owned.has(p.id) && !isSkipped(game, p.id) && !listing?.why?.[p.id]);
      catalog = leaning(fresh, request).slice(0, COMMUNITY_LIMIT);
      // Give Fizzwick the strongest offline candidates first when the local list exceeds its budget.
      const local = localRecommendations(game, entries, past, request, LOCAL_LIMIT)
        .map(({ id }) => byId.get(id)!);
      const recent = local.flatMap((pack) => {
        const plays = playsFor(pack, counts);
        return plays ? [{ id: pack.id, ...plays }] : [];
      });
      const localIds = new Set(local.map((p) => p.id));
      const communityIds = new Set(catalog.map((p) => p.id));
      const seen = new Set<string>();
      await streamLines({
        system: 'You are Fizzwick, the Party Box pack guide. Suggest only playable picks from the supplied lists. Keep reasons short and friendly.'
          + (onmake ? '' : ' Do not return CONJURE lines for this screen.'),
        prompt: buildRecommendPrompt(gameName(game), local, catalog, recent, request),
        tier: 'fast',
        maxTokens: 450,
        signal,
        isPrivate: local.some((p) => ownPack(game, p.id)?.private === true),
        onLine(line) {
          if (signal.aborted || results.length >= 4) return;
          const pick = parseRecommendLine(line, localIds, communityIds);
          if (!pick || (pick.kind === 'conjure' && !onmake)) return;
          const key = recommendationKey(pick);
          if (seen.has(key)) return;
          seen.add(key);
          results = [...results, pick];
        },
      });
      if (!signal.aborted && !results.length) message = 'Fizzwick didn’t find a usable pick. Try another vibe.';
    } catch (err) {
      if (!signal.aborted) message = err instanceof Error ? err.message : 'Fizzwick couldn’t get through. Try again.';
    } finally {
      if (!signal.aborted) asking = false;
    }
  }

  async function get(id: string) {
    if (getting || !catalog.some((p) => p.id === id)) return;
    if (got[id]) { ontick(got[id]); return; }
    if (ownedIds(game).has(id)) {
      message = 'You already have that pack. Look for it in your pack list.';
      return;
    }
    getting = id;
    message = '';
    const signal = lifecycle.signal;
    try {
      const result = await getPack(game, id, signal);
      if (signal.aborted) return;
      if (!result.ok) { message = failureWords(result.reason); return; }
      if (result.pack.id !== id) { message = 'Community returned a different pack. Try again.'; return; }
      if (ownedIds(game).has(id)) {
        message = 'You already have that pack. Look for it in your pack list.';
        return;
      }
      const saved = importLibraryPack(game, result.pack);
      if ('error' in saved) { message = saved.error; return; }
      const pack = saved.saved[0];
      if (pack) {
        got = { ...got, [id]: pack.id };
        onget(pack.id);
      }
    } catch {
      if (!signal.aborted) message = 'Couldn’t get that Community pack. Try again.';
    } finally {
      if (!signal.aborted) getting = null;
    }
  }

  function make() {
    onclose();
    onmake?.();
  }
</script>

<Popup title="Pick what to play next" {onclose}>
  <section aria-label="Local suggestions">
    <div class="heading">
      <strong>On this phone</strong>
      <button type="button" onclick={() => offset += 1} disabled={ranked.length <= 3}>Shuffle</button>
    </div>
    {#each offline as pick (pick.id)}
      {@const pack = byId.get(pick.id)}
      {#if pack}
        <div class="pick">
          <div><strong>{pack.name}</strong><p>{pick.reason}</p></div>
          <button type="button" disabled={selected.includes(pack.id)} onclick={() => ontick(pack.id)}>
            {selected.includes(pack.id) ? 'Ticked ✓' : 'Tick'}
          </button>
        </div>
      {/if}
    {:else}
      <p>No local packs match this pick.</p>
    {/each}
  </section>

  {#if configured}
    <form onsubmit={(e) => { e.preventDefault(); void ask(); }}>
      <textarea
        bind:this={promptEl}
        rows="2"
        aria-label="What are you in the mood for?"
        placeholder="e.g. not League, or similar vibe to Touhou"
        bind:value={prompt}
        maxlength="240"
        enterkeyhint="send"
        oninput={() => { offset = 0; growPrompt(); }}
        onkeydown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void ask(); } }}
      ></textarea>
      <div class="chips">
        {#each chips as chip (chip)}
          <button type="button" aria-pressed={prompt === chip} onclick={() => { prompt = chip; offset = 0; }}>{chip}</button>
        {/each}
      </div>
      <button type="submit" disabled={asking || getting !== null}>🧙 Ask Fizzwick</button>
    </form>
  {/if}

  <div aria-live="polite">
    {#if asking}<p>Fizzwick is picking…</p>{/if}
    {#if message}<p>{message}</p>{/if}
  </div>
  {#if results.length}
    <section aria-label="Fizzwick’s suggestions">
      {#each results as pick (recommendationKey(pick))}
        {#if pick.kind === 'conjure'}
          <div class="pick">
            <div><small>New pack idea</small><strong>{pick.topic}</strong><p>{pick.reason}</p></div>
            <button type="button" onclick={make}>✨ Open pack maker</button>
          </div>
        {:else if pick.kind === 'local'}
          {@const pack = byId.get(pick.id)}
          {#if pack}
            <div class="pick">
              <div><strong>{pack.name}</strong><p>{pick.reason}</p></div>
              <button type="button" disabled={selected.includes(pack.id)} onclick={() => ontick(pack.id)}>
                {selected.includes(pack.id) ? 'Ticked ✓' : 'Tick'}
              </button>
            </div>
          {/if}
        {:else}
          {@const pack = catalog.find((p) => p.id === pick.id)}
          {#if pack}
            {@const ticked = selected.includes(got[pack.id])}
            <div class="pick">
              <div><small>Community</small><strong>{pack.name}</strong><p>{pick.reason}</p></div>
              <button type="button" disabled={ticked || getting !== null} onclick={() => get(pack.id)}>
                {ticked ? 'Ticked ✓' : getting === pack.id ? 'Getting…' : got[pack.id] ? 'Tick' : '+ Get & tick'}
              </button>
            </div>
          {/if}
        {/if}
      {/each}
    </section>
  {/if}
</Popup>

<style>
  section, form { display: grid; gap: var(--s-2); }
  form { margin-top: var(--s-4); }
  .heading, .pick, .chips { display: flex; align-items: center; gap: var(--s-2); }
  .heading, .pick { justify-content: space-between; }
  .chips { flex-wrap: wrap; }
  .pick { padding: var(--s-2); border: 1px solid var(--line); border-radius: var(--r-md); background: var(--surface); }
  .pick > div { min-width: 0; overflow-wrap: anywhere; }
  small { display: block; color: var(--text-faint); }
  p { color: var(--text-dim); font-size: 0.88rem; margin: 0; }
  [aria-live] p { margin: var(--s-2) 0; }
  textarea, button { color: var(--text); border: 1px solid var(--line); background: var(--overlay); min-height: var(--tap-min); }
  textarea {
    width: 100%; border-radius: var(--r-md); padding: var(--s-2) var(--s-3);
    font: inherit; font-size: max(16px, 1rem); line-height: 1.35;
    resize: none; overflow-y: auto; max-height: 168px;
  }
  button { border-radius: var(--r-pill); padding: 0 var(--s-2); flex: none; font-size: 0.85rem; }
  button[aria-pressed='true'] { border-color: var(--accent); }
</style>
