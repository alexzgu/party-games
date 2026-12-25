<script lang="ts">
  import { onDestroy, untrack, type Snippet } from 'svelte';
  import Screen from './Screen.svelte';
  import Button from './Button.svelte';
  import Segmented from './Segmented.svelte';
  import MagicWords from './MagicWords.svelte';
  import CommunityFilters from './CommunityFilters.svelte';
  import CommunityItems from './CommunityItems.svelte';
  import CommunityRow from './CommunityRow.svelte';
  import CommunityMake from './CommunityMake.svelte';
  import PackPicture from './PackPicture.svelte';
  import PinnedPanel from './PinnedPanel.svelte';
  import type { PackGameId } from '../app.config';
  import { hasKey } from '../lib/wizardRoute';
  import { failureWords, getPack, hasPass, importLibraryPack, listPacks, namesIfImported, namesNote, ownedIds, starPack, type Failure, type LibraryFull, type LibraryPack, type Sort } from '../lib/library';
  import { cachedListing, keepListing, listingKey, starInListings, type Listing } from '../lib/communityCache';
  import { isSkipped, rereadMarks, setSkipped } from '../lib/communityMarks.svelte';
  import { rereadShared } from '../lib/shareLog.svelte';
  import { forYouKey, loadForYou } from '../lib/communityForYou';
  import { searchPacks } from '../lib/communityRank';
  import { ENOUGH, fits, hasMore, loadPages } from '../lib/communityPages';
  import { addedNote, readFilters, readView, viewUrl, type CommunityView, type Filters } from '../lib/communityView';
  import { NO_ROOM, unitOf, type ImportResult } from '../lib/packfile';
  import { back, go, route, swap } from '../lib/router.svelte';
  import { sfx } from '../lib/sound';

  // The Community library for one game: packs Fizzwick made on friends' phones. Search names,
  // descriptions and sharers, best for this phone, most stars or newest first, filter by what this phone has or skips, tap one to
  // see everything in it, then import it (saved like a pack file), skip it or star it (with the
  // magic words). Opened over a game's pack list and as the Community page
  // (pages/CommunityPage.svelte). The search, order, filters and open pack live in the address
  // (communityView.ts; the preview is its own history entry) and loaded lists, unfiltered, in
  // communityCache.ts, so Back, a reload or an import finds the list as it was left.
  let { game, onclose, onimport, stay = false, closeLabel = 'Back to the packs', head, onmake }: {
    game: PackGameId;
    onclose: () => void;
    /** A pack was saved on this phone. */
    onimport: (r: Exclude<ImportResult, { error: string }>) => void;
    /** After an import, back to the list with a note (the Community page); else the host closes it. */
    stay?: boolean;
    closeLabel?: string;
    /** Above the list, under the header, always shown (the Community page's game picker). */
    head?: Snippet;
    /** The "+" at the bottom right: this game's "Make a pack" screen; without it no "+". */
    onmake?: () => void;
  } = $props();

  const SORTS = [{ value: 'foryou' as Sort, label: 'For you', tip: 'New packs you don’t have first; near-copies further down' }, { value: 'stars' as Sort, label: 'Most stars' }, { value: 'new' as Sort, label: 'Newest' }];
  const view = $derived(readView(route.params));
  const filters = $derived(readFilters(route.params));
  function setView(patch: Partial<CommunityView & Filters>) {
    // Another search or order is another list: from its top, the last import's note gone.
    if (patch.q !== undefined || patch.sort) {
      note = '';
      wrap?.querySelector('[data-keep-scroll="community-list"]')?.scrollTo(0, 0);
    }
    swap(viewUrl(route.path, route.params, patch));
  }
  /** A filter other than the default shortens the list: said while the filters are folded away (the search never folds). */
  const narrowed = $derived(filters.own !== 'all' || filters.skip !== 'unskipped');

  // Another game's list (chosen on the Community page) starts from its top.
  // svelte-ignore state_referenced_locally
  let seenGame = game;
  $effect(() => {
    const g = game;
    untrack(() => {
      if (g === seenGame) return;
      seenGame = g;
      wrap?.querySelector('[data-keep-scroll="community-list"]')?.scrollTo(0, 0);
    });
  });

  // What is typed; it reaches the address (and the list) once the typing stops.
  // svelte-ignore state_referenced_locally
  let query = $state(view.q);
  $effect(() => {
    const q = query.trim();
    if (q === untrack(() => view.q)) return;
    const t = setTimeout(() => setView({ q }), 300);
    return () => clearTimeout(t);
  });

  /** "For you", and any search, looks through the game's whole catalog on this phone (communityForYou.ts); the other orders come from the server a page at a time. */
  const whole = $derived(view.sort === 'foryou' || !!view.q);
  const key = $derived(whole ? forYouKey(game) : listingKey(game, view.q, view.sort));
  // Raw state: lists are replaced whole, never deep-proxied or deep-copied. A list kept from
  // before shows at once, so the router can put its scroll back.
  // svelte-ignore state_referenced_locally
  let listing = $state.raw<Listing | null>(cachedListing(key) ?? null);
  let failure = $state<string | null>(null);
  let moreFailure = $state<string | null>(null);
  let loadingMore = $state(false);
  /** What the Community page says after an import, until the next search, game or preview. */
  let note = $state('');
  let ctrl: AbortController | null = null;
  let shownKey = '';

  const count = (n: number) => `${n} ${unitOf(game, n)}`;

  /** Bumped when packs or marks may have changed elsewhere (another tab), so they are read again. */
  let packsSeen = $state(0);
  function look() {
    rereadMarks();
    rereadShared();
    packsSeen++;
  }
  // Read once per change, not per row.
  const mine = $derived.by(() => { void packsSeen; return ownedIds(game); });
  const owned = (p: LibraryPack): boolean => mine.has(p.id);
  const fitting = (packs: readonly LibraryPack[]) => packs.filter((p) => fits(filters, { owned: owned(p), skipped: isSkipped(game, p.id) }));
  /** What the server found besides, in a library bigger than its catalog; `key` is the search it answers. */
  let beyond = $state.raw<{ key: string; packs: LibraryPack[] } | null>(null);
  const searchKey = $derived(view.q && listing?.more ? listingKey(game, view.q, view.sort) : '');
  /** The list before the filters: a search's finds, in the chosen order. */
  const found = $derived.by(() => {
    const packs = listing?.packs ?? [];
    if (!view.q) return packs;
    const hits = searchPacks(packs, view.q);
    if (searchKey && beyond?.key === searchKey) {
      const seen = new Set(hits.map((p) => p.id));
      hits.push(...beyond.packs.filter((p) => !seen.has(p.id)));
    }
    if (view.sort === 'stars') hits.sort((a, b) => b.stars - a.stars || b.updated - a.updated);
    if (view.sort === 'new') hits.sort((a, b) => b.updated - a.updated);
    return hits;
  });
  const shown = $derived(fitting(found));
  const pagesLeft = $derived(!whole && !!listing && hasMore(listing));
  const searching = $derived(!!searchKey && beyond?.key !== searchKey);

  $effect(() => {
    const k = searchKey;
    if (!k) return;
    const { q, sort } = untrack(() => view);
    const c = new AbortController();
    void listPacks(untrack(() => game), { q, sort: sort === 'new' ? 'new' : 'stars', signal: c.signal, pass: false }).then((r) => {
      if (c.signal.aborted) return;
      beyond = { key: k, packs: r.ok ? r.packs : [] };
      moreFailure = r.ok ? null : r.message ?? failureWords(r.reason);
    });
    return () => c.abort();
  });

  /** Loads the first page, or the pages after the list's, until `want` packs fit the filters. */
  async function load(first: boolean, want = ENOUGH) {
    ctrl?.abort();
    const c = (ctrl = new AbortController());
    const k = key;
    const g = game;
    const { q, sort } = view;
    const base = first ? null : listing;
    if (first) listing = null;
    failure = moreFailure = null;
    loadingMore = true;
    let message: string | undefined;
    let reason: Failure | null;
    if (whole || sort === 'foryou') {
      const r = await loadForYou(g, c.signal);
      if (c.signal.aborted) return;
      if (r.ok) { listing = r.listing; keepListing(k, r.listing); } else message = r.message;
      reason = r.ok ? null : r.reason;
    } else reason = await loadPages(base, async (page) => {
      const result = await listPacks(g, { q, sort, page, signal: c.signal });
      if (!result.ok) message = result.message;
      return result;
    },
      (l) => fitting(l.packs).length >= want, (l) => { listing = l; keepListing(k, l); }, () => c.signal.aborted);
    if (c.signal.aborted) return;
    loadingMore = false;
    if (!reason) return;
    const f = message ?? failureWords(reason === 'missing' ? 'server' : reason); // no list at all: a server without the library
    if (listing) moreFailure = f; else failure = f;
  }

  // A new game, search or order shows its kept list, else loads its first page.
  $effect(() => {
    const k = key;
    untrack(() => {
      if (k === shownKey) return;
      const switched = !!shownKey;
      if (switched) note = '';
      shownKey = k;
      ctrl?.abort();
      loadingMore = false;
      moreFailure = null;
      const kept = cachedListing(k);
      if (!kept) { void load(true); return; }
      listing = kept;
      failure = null;
      if (switched) fillUp();
    });
  });

  /** A press that left too few packs on screen loads further pages. */
  function fillUp() {
    if (pagesLeft && !loadingMore && shown.length < ENOUGH) void load(false);
  }

  function filter(f: Partial<Filters>) {
    note = '';
    setView(f);
    fillUp();
  }

  function skip() {
    if (!open) return;
    const on = !isSkipped(game, open.id);
    starNote = '';
    if (!setSkipped(game, open.id, on)) starNote = NO_ROOM;
    else if (on) closePreview();
  }

  /** The pack open in the preview (from the address), while it loads and once it has. */
  const openId = $derived(view.pack);
  let open = $state.raw<LibraryFull | null>(null);
  /** The names the open pack would be saved under. */
  const names = $derived.by(() => { void packsSeen; return open ? namesIfImported(game, open) : []; });
  let openFailure = $state<Failure | null>(null);
  let starring = $state(false);
  let starNote = $state('');
  let askWords = $state(false);
  let importError = $state('');
  const gone = new AbortController();
  onDestroy(() => { gone.abort(); ctrl?.abort(); });
  let wrap: HTMLElement | undefined = $state();

  async function fetchPreview(id: string) {
    open = null;
    openFailure = null;
    const r = await getPack(game, id, gone.signal);
    if (gone.signal.aborted || openId !== id) return;
    if (r.ok) open = r.pack;
    else openFailure = r.reason;
  }

  $effect(() => {
    const id = openId;
    untrack(() => {
      starNote = '';
      importError = '';
      askWords = false;
      if (!id) { open = null; openFailure = null; packsSeen++; return; } // an import just now counts as owned
      // A layer scrolling on its own (the overlay) shows the preview from its top; the page's own
      // scroll is the router's.
      wrap?.closest<HTMLElement>('[data-keep-scroll]')?.scrollTo(0, 0);
      void fetchPreview(id);
    });
  });

  function preview(id: string) {
    const q = query.trim();
    if (q !== view.q) setView({ q }); // a search still being typed is kept for Back
    note = '';
    go(viewUrl(route.path, route.params, { pack: id }));
  }

  const closePreview = () => back(viewUrl(route.path, route.params, { pack: null }));

  // Once the magic words are said here, the open pack is read again to learn whether it is starred.
  $effect(() => {
    if (askWords && hasPass() && openId) {
      askWords = false;
      void fetchPreview(openId);
    }
  });

  async function toggleStar() {
    if (!open || starring) return;
    starNote = '';
    starring = true;
    const id = open.id;
    const r = await starPack(id, !open.starred);
    starring = false;
    if (gone.signal.aborted) return;
    if (!r.ok) {
      starNote = r.message ?? failureWords(r.reason);
      // An expired or refused pass was forgotten (library.ts): the words box comes back here.
      if (r.reason === 'pass') askWords = true;
      return;
    }
    if (r.starred) sfx.tick();
    if (open?.id === id) open = { ...open, stars: r.stars, starred: r.starred };
    starInListings(id, r.stars, r.starred);
    listing = cachedListing(key) ?? listing;
  }

  /** The preview last imported: a second tap on Import (a double tap) imports nothing and goes back once. */
  let taken: LibraryFull | null = null;
  function take() {
    if (!open || taken === open) return;
    taken = open;
    const r = importLibraryPack(game, open);
    if ('error' in r) { importError = r.error; taken = null; return; }
    sfx.correct();
    onimport(r);
    if (!stay) return;
    note = addedNote(game, r);
    closePreview();
  }
</script>

{#snippet pinned()}
  {@render head?.()}
  <div class="search">
    <input type="text" inputmode="search" placeholder="Search names and descriptions" bind:value={query} maxlength="100" autocomplete="off" enterkeyhint="search" aria-label="Search Community packs" />
  </div>
{/snippet}

{#snippet added()}
  <div class="added">
    <p role="status">{note}</p>
    <button type="button" class="hide" aria-label="Hide this note" onclick={() => (note = '')}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>
    </button>
  </div>
{/snippet}

<svelte:window onstorage={look} onfocus={look} />
<svelte:document onvisibilitychange={look} />

<div class="community" bind:this={wrap}>
{#if openId}
  <Screen embedded={!stay} title={names[0] ?? open?.name ?? 'Community pack'} onback={closePreview} backLabel="Back to the Community packs">
    {#if open}
      <div class="about">
        {#if open.cover}<span class="cover"><PackPicture picture={open.cover} /></span>{/if}
        {#if open.blurb}<p class="blurb">{open.blurb}</p>{/if}
        <p class="faint">{count(open.count)} · ★ {open.stars}</p>
        {#if namesNote(open.name, names)}<p class="small saves">{namesNote(open.name, names)}</p>{/if}
        {#if open.leftOut}<p class="faint small">{open.leftOut} more left out: already in the built-in packs, or not usable in this game.</p>{/if}
        {#if open.username}<p><span class="who">{open.username}</span></p>{/if}
      </div>
      <div class="star">
        {#if hasPass()}
          <Button variant="secondary" size="sm" onclick={toggleStar} disabled={starring} tip={open.starred ? 'Takes your star back' : 'Adds your star to this pack'}>{open.starred ? '★ Starred' : '☆ Star it'}</Button>
        {:else}
          <button type="button" class="hint" onclick={() => (askWords = !askWords)} aria-expanded={askWords} data-tip="Starring needs the magic words the host told you">☆ Magic words</button>
        {/if}
        <Button variant="secondary" size="sm" onclick={skip} tip={isSkipped(game, open.id) ? 'Lists this pack again on this phone' : 'Leaves this pack out of the list on this phone'}>{isSkipped(game, open.id) ? 'Unskip' : 'Skip'}</Button>
      </div>
      {#if askWords}
        {#if hasKey()}<p class="faint small">Stars need the magic words; this phone uses the host's key.</p>
        {:else}<MagicWords intro="Say the magic words the host told you:" />{/if}
      {/if}
      {#if starNote}<p class="bad small" role="status">{starNote}</p>{/if}
      {#if open.ready && 'error' in open.ready}<p class="faint">{open.ready.error}</p>
      {:else}<CommunityItems {game} items={open.items} extra={open.extra} />{/if}
    {:else if openFailure}
      <div class="state">
        <p>{failureWords(openFailure)}</p>
        {#if openFailure !== 'missing'}<Button variant="secondary" size="sm" onclick={() => openId && fetchPreview(openId)}>Try again</Button>{/if}
      </div>
    {:else}
      <p class="faint state" role="status">Opening the pack…</p>
    {/if}
    {#snippet actions()}
      {#if importError}<p class="bad small" role="alert">{importError}</p>{/if}
      {#if open}<Button size="lg" onclick={take} disabled={!!open.ready && 'error' in open.ready} tip="Saves this pack on this device so you can play it">Import</Button>{/if}
    {/snippet}
  </Screen>
{:else}
  <Screen embedded={!stay} fill keep="community-screen" title="Community" onback={onclose} backLabel={closeLabel} actions={note ? added : undefined}>
    <PinnedPanel kind="community" label="community-h" foldId="community-tools" foldName="filters"
      foldNote={narrowed ? 'filters on' : ''} keep="community-list" notice={pinned}>
      {#snippet top()}
        <Segmented label="Order" options={SORTS} bind:value={() => view.sort, (sort) => setView({ sort })} />
        <CommunityFilters {filters} onchange={filter} />
      {/snippet}
      {#snippet row(toggle)}
        <div class="row">
          <h3 id="community-h">Packs</h3>
          {@render toggle()}
        </div>
      {/snippet}
      <div class="stage">
        <div class="body">{@render list()}</div>
        {#if onmake}<CommunityMake {onmake} />{/if}
      </div>
    </PinnedPanel>
  </Screen>
{/if}
</div>

{#snippet list()}
    {#if failure}
      <div class="state">
        <p>{failure}</p>
        <Button variant="secondary" size="sm" onclick={() => load(true)}>Try again</Button>
      </div>
    {:else if !listing || ((loadingMore || searching) && !shown.length)}
      <p class="faint state" role="status">Looking through the library…</p>
    {:else if !found.length}
      <p class="faint state">{view.q ? `No packs match “${view.q}”.` : 'No packs here yet. Packs Fizzwick makes show up here.'}</p>
    {:else}
      {#if !shown.length}<p class="faint state">{pagesLeft ? 'None of the packs loaded so far fit these filters.' : 'No packs fit these filters.'}</p>{/if}
      <ul class="list">
        {#each shown as p (p.id)}
          <li>
            <CommunityRow pack={p} owned={owned(p)} skipped={isSkipped(game, p.id)} why={whole ? listing?.why?.[p.id] : undefined} onopen={() => preview(p.id)} />
          </li>
        {/each}
      </ul>
      {#if moreFailure}<p class="bad small" role="status">{moreFailure}</p>{/if}
      {#if whole && listing.more && !view.q}<p class="faint small">There are more packs than fit here. Search to find the rest.</p>{/if}
      {#if pagesLeft}
        <Button variant="secondary" onclick={() => load(false, shown.length + ENOUGH)} disabled={loadingMore}>{loadingMore ? 'Loading…' : 'Show more'}</Button>
      {/if}
    {/if}
{/snippet}

<style>
  .community { display: contents; }
  .row { display: flex; align-items: center; gap: var(--s-2); min-height: var(--tap-min); padding-bottom: var(--s-2); }
  .row h3 { flex: 1; margin: 0; font-size: 1.05rem; }
  .search { padding-bottom: var(--s-2); }
  /* Fills the scroller, so the "+" sits at its bottom even over a short list; the list ends with
     room for it (54px and its margin) so it never covers the last row or "Show more". */
  .stage { min-height: 100%; display: flex; flex-direction: column; }
  .body { flex: 1; display: flex; flex-direction: column; gap: var(--s-3); padding-bottom: calc(54px + var(--s-4)); }
  .state { display: flex; flex-direction: column; align-items: flex-start; gap: var(--s-2); margin: 0; padding: var(--s-2) 0; }
  .state p { margin: 0; }
  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s-2); }
  /* The sharing phone's username: a small, quiet chip. */
  .who {
    display: inline-block; max-width: 100%; padding: 1px var(--s-2); border-radius: var(--r-pill); background: var(--overlay);
    color: var(--text-faint); font-size: 0.8rem; font-weight: 600; overflow-wrap: anywhere;
  }
  .about { display: flex; flex-direction: column; gap: 2px; }
  .about p { margin: 0; }
  .cover { width: 96px; height: 96px; margin-bottom: var(--s-2); overflow: hidden; border-radius: var(--r-md); }
  .about .blurb { color: var(--text-dim); font-size: 0.9rem; line-height: 1.25; overflow-wrap: anywhere; }
  .star { display: flex; align-items: center; flex-wrap: wrap; gap: var(--s-2) var(--s-3); }
  .small { margin: 0; font-size: 0.9rem; }
  .saves { color: var(--text-dim); font-weight: 600; }
  .hint {
    min-height: 44px; padding: 0 var(--s-3); border: 1.5px dashed var(--line-strong); border-radius: var(--r-pill);
    background: transparent; color: var(--text-dim); font-weight: 600; font-size: 0.9rem;
  }
  .bad { margin: 0; color: var(--bad-ink); font-weight: 600; }
  /* The note after an import, pinned at the bottom over the list it came back to. */
  .added { display: flex; align-items: center; gap: var(--s-2); padding: var(--s-2) var(--s-2) var(--s-2) var(--s-4); border-radius: var(--r-md); background: color-mix(in srgb, var(--c-good) 18%, var(--surface)); }
  .added p { flex: 1; margin: 0; font-weight: 600; font-size: 0.95rem; line-height: 1.3; overflow-wrap: anywhere; }
  .hide { flex: none; width: 44px; height: 44px; display: grid; place-items: center; border: 0; border-radius: var(--r-pill); background: transparent; color: var(--text-dim); }
</style>
