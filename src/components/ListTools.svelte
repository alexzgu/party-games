<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import { FEW, SORTS, loadPrefs, savePrefs, type SortKey } from '../lib/listing';

  // A list's header row: a title on the left, a small search toggle and the sort
  // pill on the right. Search opens a slim bar. The pill is a plain drop-down (the phone's own
  // picker) showing the order in use. Both stay as the phone left them.
  let {
    key,
    query = $bindable(''),
    sort = $bindable<SortKey>('suggested'),
    placeholder = 'Search',
    shown,
    total,
    title,
    extra,
    packHistory = false,
    view,
  }: {
    /** Remembers this list's toggles and order, e.g. 'forehead:decks'. */
    key: string;
    query?: string;
    sort?: SortKey;
    placeholder?: string;
    /** With a query: how many items match, to say "3 of 120". */
    shown?: number;
    total?: number;
    title?: Snippet;
    /** More controls at the end of the row (e.g. an "Edit decks" link). */
    extra?: Snippet;
    packHistory?: boolean;
    /** The other way to show the list, offered under the orders. */
    view?: { label: string; onselect: () => void };
  } = $props();

  // Read once on mount: a list's key never changes while it is on screen.
  const prefs = untrack(() => loadPrefs(key));
  let searching = $state(prefs.search);
  sort = untrack(() => prefs.sort === 'notPlayed' && !packHistory ? 'suggested' : prefs.sort);
  let input = $state<HTMLInputElement>();
  /** The whole list is in sight: no search or sort to look past, unless one is in use. */
  const few = $derived(total !== undefined && total <= FEW);
  const sorts = $derived(SORTS.filter((s) => packHistory || s.value !== 'notPlayed'));

  function persist() {
    savePrefs(key, { search: searching, sort });
  }
  function toggleSearch() {
    searching = !searching;
    if (!searching) query = '';
    else queueMicrotask(() => input?.focus());
    persist();
  }
  function change(e: Event & { currentTarget: HTMLSelectElement }) {
    if (e.currentTarget.value !== 'view') return pick(e.currentTarget.value as SortKey);
    e.currentTarget.value = sort;
    view?.onselect();
  }
  function pick(v: SortKey) {
    sort = v;
    persist();
  }
</script>

<div class="tools">
  <div class="row">
    <div class="title">{@render title?.()}</div>
    {#if !few || searching}
    <button class="icon" class:on={searching} aria-pressed={searching} aria-label="Search" onclick={toggleSearch} data-tip={searching ? 'Closes the search and shows everything' : 'Search this list'}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.4" /><path d="M15.5 15.5 20 20" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" /></svg>
    </button>
    {/if}
    {#if !few || sort !== 'suggested'}
    <!-- The select lies clear over the pill, so the whole pill opens it. -->
    <span class="sort" class:on={sort !== 'suggested'}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 4v15M3.5 15.5 7 19l3.5-3.5M17 20V5M13.5 8.5 17 5l3.5 3.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg>
      <span class="now" aria-hidden="true">{sorts.find((s) => s.value === sort)?.label}</span>
      <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 9.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <select aria-label="Sort by" value={sort} onchange={change} data-tip={view ? 'Change the order, or how the list looks' : 'Change the order of this list'}>
        {#each sorts as s (s.value)}<option value={s.value}>{s.label}</option>{/each}
        {#if view}<hr /><option value="view">{view.label}</option>{/if}
      </select>
    </span>
    {/if}
    {@render extra?.()}
  </div>

  {#if searching}
    <div class="search fade-in">
      <input bind:this={input} type="search" aria-label={placeholder} bind:value={query} {placeholder} enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" />
      {#if query}
        {#if shown !== undefined && total !== undefined}<span class="count">{shown} of {total}</span>{/if}
        <button class="clear" aria-label="Clear search" onclick={() => { query = ''; input?.focus(); }}>✕</button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .tools { container-type: inline-size; display: flex; flex-direction: column; gap: var(--s-2); margin-bottom: var(--s-3); }
  /* One line, unless PinnedPanel sets --tools-* (a pack editor on a narrow phone): then a title too
     long to sit beside the buttons takes a line of its own. The 14px between those lines keeps
     the 44px tap area of a link in the title (Fix) off the buttons under it. */
  .row { display: flex; flex-wrap: var(--tools-wrap, nowrap); align-items: center; justify-content: flex-end; gap: 14px var(--s-1); min-height: 44px; }
  .title { flex: 1 1 var(--tools-title, 0%); min-width: 0; }
  .icon {
    flex: none; width: var(--tap-min); height: var(--tap-min); border: 0; border-radius: var(--r-pill); display: grid; place-items: center;
    color: var(--text-faint); background: transparent; transition: color var(--dur-fast), background var(--dur-fast);
  }
  .icon.on { color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
  .search {
    display: flex; align-items: center; gap: var(--s-2); height: 44px; padding: 0 6px 0 var(--s-4);
    background: var(--bg-sunk); border: 1.5px solid var(--line); border-radius: var(--r-pill);
  }
  .search:focus-within { border-color: color-mix(in srgb, var(--accent) 60%, var(--line)); }
  .search input { flex: 1; min-width: 0; height: 100%; background: none; border: 0; color: var(--text); font: inherit; font-size: max(16px, 1rem); }
  .search input::-webkit-search-cancel-button { display: none; }
  .count { flex: none; font-size: 0.8rem; color: var(--text-faint); }
  .clear { position: relative; flex: none; width: 32px; height: 32px; border: 0; border-radius: 50%; display: grid; place-items: center; color: var(--text-dim); background: var(--overlay); font-size: 0.8rem; }
  /* Small controls are tapped through a clear area 45 px tall and at least 44 px wide around them,
     drawn no bigger. It reaches into the gaps around them and never onto another control (the
     clear button's may lie over the edge of the "3 of 12" count, which is plain text). */
  .clear::after { content: ''; position: absolute; inset: -6.5px -6px; }
  .sort {
    position: relative; flex: none; height: 36px; display: inline-flex; align-items: center; gap: 4px; padding: 0 8px;
    border-radius: var(--r-pill); border: 1.5px solid var(--line-strong); background: var(--surface); color: var(--text-dim);
    font-size: 0.85rem; font-weight: 700; white-space: nowrap;
  }
  .sort.on { color: var(--text); border-color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, var(--surface)); }
  .sort:focus-within:has(:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
  .sort select { position: absolute; inset: calc((100% - 45px) / 2) -1.5px; width: calc(100% + 3px); height: 45px; min-height: 0; padding: 0; opacity: 0; cursor: pointer; font-size: 16px; }
  /* A phone's row has no room for the usual order's name beside the title, only for one chosen. */
  .now { display: none; max-width: 4rem; overflow: hidden; text-overflow: ellipsis; }
  .on .now { display: inline; }
  @container (min-width: 480px) { .now { display: inline; max-width: none; } }
</style>
