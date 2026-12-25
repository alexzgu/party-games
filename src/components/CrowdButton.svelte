<script lang="ts">
  import Popup from './Popup.svelte';
  import { GAMES } from '../app.config';
  import { crowdLabel, CROWD_MAX, seats } from '../lib/gamesView';
  import { crowd } from '../lib/gamesPage.svelte';
  import { sfx } from '../lib/sound';
  import { haptic } from '../lib/haptics';

  // "How many?" beside the categories: tap how many of you there are and the page behind keeps
  // only the games that many can play. One number for the main menu and the Games page, kept until
  // the app closes. Tapping the number it holds takes it off again.
  let open = $state(false);
  const NUMBERS = Array.from({ length: CROWD_MAX }, (_, i) => i + 1);
  const fits = (n: number) => GAMES.filter((g) => seats(g.players, n)).length;

  function set(n: number) {
    crowd.n = n === crowd.n ? 0 : n;
    open = false;
    sfx.tap();
    haptic.light();
  }
</script>

<button class="crowd" class:on={crowd.n > 0} aria-haspopup="dialog" onclick={() => (open = true)} data-tip="Shows only the games that work for that many people">
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="9" cy="8" r="3.4"/><path d="M2.8 19.5c.4-3.6 2.9-5.7 6.2-5.7s5.8 2.1 6.2 5.7M15.6 5a3.3 3.3 0 0 1 0 6.2M17.8 14.3c1.9.8 3.1 2.5 3.4 5.2"/></svg>
  <span>{crowdLabel(crowd.n)}</span>
</button>

{#if open}
  <Popup title="How many of you?" onclose={() => (open = false)}>
    <div class="grid" role="group" aria-label="People playing">
      {#each NUMBERS as n (n)}
        <button aria-pressed={n === crowd.n} onclick={() => set(n)} aria-label="{n}{n === CROWD_MAX ? ' or more' : ''}, {fits(n)} games">
          <b>{n}{n === CROWD_MAX ? '+' : ''}</b><small>{fits(n)} games</small>
        </button>
      {/each}
      <button class="any" aria-pressed={!crowd.n} onclick={() => set(0)}><b>Any</b><small>show all</small></button>
    </div>
  </Popup>
{/if}

<style>
  .crowd {
    flex: none; display: flex; align-items: center; gap: var(--s-2); min-height: var(--tap-md); padding: 0 var(--s-3);
    border: 1.5px solid var(--line-strong); border-radius: var(--r-md); background: var(--surface); color: var(--text); font-weight: 700; white-space: nowrap;
  }
  .crowd.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, var(--surface)); }
  .crowd:active { transform: scale(0.98); }
  svg { flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; color: var(--text-dim); }
  .on svg { color: var(--accent); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(4.4rem, 1fr)); gap: var(--s-2); }
  .grid button {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: var(--tap-lg); padding: var(--s-2) 0;
    border: 1.5px solid transparent; border-radius: var(--r-md); background: var(--surface); color: var(--text);
    transition: transform var(--dur-fast) var(--ease-out);
  }
  .grid button:active { transform: scale(0.94); }
  .grid [aria-pressed='true'] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 20%, var(--surface)); }
  b { font-family: var(--font-display); font-weight: 800; font-size: 1.5rem; line-height: 1; }
  small { color: var(--text-dim); font-weight: 600; font-size: max(min(var(--text-floor), calc(0.75rem / var(--text-scale))), 0.75rem); }
</style>
