<script lang="ts">
  import Screen from '../components/Screen.svelte';
  import Segmented from '../components/Segmented.svelte';
  import Button from '../components/Button.svelte';
  import GameCard from '../components/GameCard.svelte';
  import CategoryEditor from '../components/CategoryEditor.svelte';
  import CategoryMenu from '../components/CategoryMenu.svelte';
  import CrowdButton from '../components/CrowdButton.svelte';
  import { GAMES, type GameId } from '../app.config';
  import { categories, clearFilters, shownGames, togglePick, type Category, type GamesState, type Order } from '../lib/gamesView';
  import { crowd, gamesPage, openedForOrder, setGamesPage } from '../lib/gamesPage.svelte';
  import { tick } from 'svelte';
  import { back, go } from '../lib/router.svelte';
  import { unlockAudio, sfx } from '../lib/sound';
  import { haptic } from '../lib/haptics';

  // Every game (#/games), opened from the main menu: in the order chosen, narrowed by categories
  // (picked in a drop-down; several picked: a game in every one) and by how many are playing. The choices stay on this
  // phone (lib/gamesPage.svelte.ts), not in the address. A game's first screen comes Back here.
  const ORDERS: { value: Order; label: string; tip?: string }[] = [
    { value: 'default', label: 'Default' },
    { value: 'az', label: 'A–Z' },
    { value: 'recent', label: 'Recent', tip: 'Games opened last on this device first' },
  ];

  const cats = $derived(categories(gamesPage.own));
  let query = $state('');
  // Recent goes by the times the page was opened with (lib/gamesPage.svelte.ts).
  const shown = $derived(shownGames(gamesPage, GAMES, openedForOrder(), crowd.n, query));
  /** The category editor: open on an own category, or on a new one (null); closed when false. */
  let editing = $state<Category | null | false>(false);
  let menu: CategoryMenu | undefined = $state();

  const change = (next: GamesState) => setGamesPage(next);
  const set = (patch: Partial<GamesState>) => change({ ...$state.snapshot(gamesPage), ...patch });

  const pick = (id: string) => change(togglePick($state.snapshot(gamesPage), id));
  const clear = () => change(clearFilters($state.snapshot(gamesPage)));
  const clearAll = () => { crowd.n = 0; query = ''; clear(); };

  async function doneEditing() {
    editing = false;
    await tick(); // the editor's focus goes back first; when what opened it is gone, the search takes it
    menu?.refocus();
  }

  function open(id: GameId) {
    unlockAudio();
    sfx.tap();
    haptic.light();
    go('/' + id);
  }
</script>

<Screen title="Games" onback={() => back('/')} backLabel="Back to the main menu">
  <Segmented label="Order" options={ORDERS} bind:value={() => gamesPage.order, (order) => set({ order })} />

  <!-- Pinned under the header: search, categories and crowd size. -->
  <div class="filters pinned-bg">
    <div class="search-wrap">
      <svg class="search-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="m20 20-3.8-3.8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
      <input
        class="search"
        type="search"
        bind:value={query}
        placeholder="Search games…"
        aria-label="Search games"
        data-tip="Filter games by name, vibe or description"
      />
      {#if query}
        <button type="button" class="search-clear" aria-label="Clear search" data-tip="Clears the search box" onclick={() => (query = '')}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>
        </button>
      {/if}
    </div>
    <div class="filter-row">
      <CategoryMenu bind:this={menu} categories={cats} picked={gamesPage.picked} ontoggle={pick} onclear={clear} onedit={(c) => (editing = c)} />
      <CrowdButton />
    </div>
  </div>

  {#if shown.length}
    <div class="list">
      {#each shown as g, i (g.id)}
        <GameCard emoji={g.emoji} name={g.name} players={g.players} description={g.description} accent={g.accent} delay={40 + Math.min(i, 8) * 50} onclick={() => open(g.id)} />
      {/each}
    </div>
  {:else}
    <div class="none">
      <p>No games fit.</p>
      <Button variant="secondary" size="sm" onclick={clearAll} tip="Shows every game again">Clear</Button>
    </div>
  {/if}
</Screen>

{#if editing !== false}<CategoryEditor category={editing} onclose={doneEditing} />{/if}

<style>
  /* Edge to edge, pinned under the header. */
  .filters {
    display: flex; flex-direction: column; gap: var(--s-2);
    position: sticky; top: var(--screen-head); z-index: var(--z-pinned);
    margin: calc(-1 * var(--s-2)) calc(-1 * var(--gutter-r)) 0 calc(-1 * var(--gutter-l));
    padding: var(--s-2) var(--gutter-r) var(--s-2) var(--gutter-l);
  }
  .filter-row { display: flex; gap: var(--s-2); }
  .filter-row > :global(.dropdown) { flex: 1; min-width: 0; }
  .search-wrap {
    position: relative; display: flex; align-items: center;
    border-radius: var(--r-md); border: 1.5px solid var(--line); background: var(--surface);
  }
  .search-wrap:focus-within { border-color: var(--accent); }
  .search-icon { position: absolute; left: var(--s-3); color: var(--text-faint); pointer-events: none; }
  .search {
    width: 100%; min-height: var(--tap-min); padding: var(--s-2) var(--s-3) var(--s-2) calc(var(--s-3) + 26px);
    border: 0; background: transparent; color: var(--text); font-size: 0.96rem; font-weight: 600;
  }
  .search::placeholder { color: var(--text-faint); font-weight: 500; }
  .search:focus { outline: none; }
  .search::-webkit-search-cancel-button { -webkit-appearance: none; appearance: none; }
  .search-clear {
    flex: none; width: var(--tap-min); height: var(--tap-min); display: grid; place-items: center;
    border: 0; border-radius: var(--r-pill); background: transparent; color: var(--text-dim);
  }
  .search-clear:active { background: var(--overlay); }
  .list { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 8.25rem), 1fr)); gap: var(--s-4) var(--s-3); }
  .none { display: flex; flex-direction: column; align-items: flex-start; gap: var(--s-2); }
  .none p { margin: 0; color: var(--text-dim); font-weight: 600; }
</style>
