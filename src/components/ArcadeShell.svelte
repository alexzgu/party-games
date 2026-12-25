<script lang="ts">
  // The frame of a game that fills one screen without scrolling (Copycat, Sweet Tooth, Paddle Battle, Solitaire): the header
  // with Back, an optional Pause and the rules, a row of numbers, then the board in all the room
  // left. On its side, a phone gets the board on the left and the rest on the right.
  import type { Snippet } from 'svelte';
  import { back } from '../lib/router.svelte';

  let { title, onback = () => back(), backLabel = 'Back', onpause, onrules, rules, hud, children, below }: {
    title: string;
    onback?: () => void;
    backLabel?: string;
    /** Shows the Pause button. */
    onpause?: () => void;
    /** The "?" was tapped: the game stops for it. */
    onrules?: () => void;
    rules: Snippet;
    hud?: Snippet;
    /** The board; it gets the room that is left and centres itself there. */
    children: Snippet;
    below?: Snippet;
  } = $props();
</script>

<div class="shell fade-in">
  <header>
    <button class="round" onclick={onback} aria-label={backLabel}>
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
    </button>
    <h2>{title}</h2>
    <div class="end">
      {#if onpause}
        <button class="round" onclick={onpause} aria-label="Pause" data-tip="Pause (Space)">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 5h4.5v14H6zM13.5 5H18v14h-4.5z" fill="currentColor" /></svg>
        </button>
      {/if}
      <div class="rules" onclickcapture={onrules}>{@render rules()}</div>
    </div>
  </header>
  {#if hud}<div class="hud">{@render hud()}</div>{/if}
  <div class="stage">{@render children()}</div>
  <div class="below">{@render below?.()}</div>
</div>

<style>
  .shell {
    height: 100dvh; max-width: 560px; margin: 0 auto; display: flex; flex-direction: column; gap: 8px; overflow: hidden;
    padding: calc(var(--safe-top) + 4px) calc(var(--safe-right) + 12px) calc(var(--safe-bottom) + 8px) calc(var(--safe-left) + 12px);
  }
  header { flex: none; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 8px; min-height: 46px; }
  h2 { font-size: 1.3rem; white-space: nowrap; }
  .end { display: flex; justify-content: flex-end; gap: 8px; }
  .rules { display: contents; }
  .round { width: 44px; height: 44px; display: grid; place-items: center; border-radius: var(--r-pill); background: var(--surface); }
  .hud { flex: none; display: flex; align-items: stretch; gap: 8px; }
  .stage { flex: 1 1 0; min-height: 0; display: grid; place-items: center; container-type: size; }
  .below { flex: none; }
  .below:empty { display: none; }
  @media (orientation: landscape) and (max-height: 520px) {
    .shell { max-width: 920px; display: grid; grid-template: auto auto 1fr / minmax(0, 1fr) minmax(250px, 320px); column-gap: 16px; }
    .stage { grid-area: 1 / 1 / 4 / 2; height: 100%; }
    header { grid-area: 1 / 2; }
    .hud { grid-area: 2 / 2; flex-wrap: wrap; align-self: start; }
    .below { grid-area: 3 / 2; align-self: end; }
  }
</style>
