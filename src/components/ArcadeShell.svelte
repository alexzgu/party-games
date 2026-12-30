<script lang="ts">
  // The frame of a game that fills one screen without scrolling (Copycat, Sweet Tooth, Paddle Battle, Solitaire, Snake for two, Jaywalkers): the header
  // with Back, an optional Pause and the rules, a row of numbers, then the board in all the room
  // left. On its side, a phone gets the board on the left and the rest on the right. With `far`, two
  // players share the device from opposite ends: one's controls above the board, the other's below,
  // or left and right of it on a phone on its side.
  import type { Snippet } from 'svelte';
  import { back } from '../lib/router.svelte';
  import { stepAside } from '../lib/fizz/fizz.svelte';

  let { title, onback = () => back(), backLabel = 'Back', onpause, onrules, rules, hud, far, shared = false, children, below }: {
    title: string;
    onback?: () => void;
    backLabel?: string;
    /** Shows the Pause button. */
    onpause?: () => void;
    /** The "?" was tapped: the game stops for it. */
    onrules?: () => void;
    rules: Snippet;
    hud?: Snippet;
    /** The controls of the player at the far end; `below` then holds the near one's. */
    far?: Snippet;
    /** Two players share the screen from opposite ends, so Back and Rules hide during play. */
    shared?: boolean;
    /** The board; it gets the room that is left and centres itself there. */
    children: Snippet;
    below?: Snippet;
  } = $props();

  $effect(() => { if (onpause) return stepAside(); });
</script>

<div class="shell fade-in" class:ends={far} class:busy={(far || shared) && onpause}>
  <header>
    <button class="round quiet" onclick={onback} aria-label={backLabel}>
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
  {#if far}<div class="far">{@render far()}</div>{/if}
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
  .far, .below { flex: none; }
  /* Sharing: Back and the rules are right by the far player's thumbs, so they wait for a pause. */
  .busy .round.quiet { visibility: hidden; }
  .busy .rules { display: none; }
  .below:empty { display: none; }
  @media (orientation: landscape) and (max-height: 520px) {
    .shell { max-width: 920px; display: grid; grid-template: auto auto 1fr / minmax(0, 1fr) minmax(250px, 320px); column-gap: 16px; }
    .stage { grid-area: 1 / 1 / 4 / 2; height: 100%; }
    header { grid-area: 1 / 2; }
    .hud { grid-area: 2 / 2; flex-wrap: wrap; align-self: start; }
    .below { grid-area: 3 / 2; align-self: end; }
    .ends { position: relative; max-width: none; grid-template: 1fr / minmax(144px, 1fr) minmax(0, 1.6fr) minmax(144px, 1fr); }
    .ends header { position: absolute; z-index: 2; grid-area: 1 / 1 / 2 / 4; inset: 0 0 auto; pointer-events: none; }
    .ends header > * { pointer-events: auto; }
    .ends h2 { visibility: hidden; }
    .ends .below { grid-area: 1 / 1; align-self: center; }
    .ends .stage { grid-area: 1 / 2; }
    .ends .far { grid-area: 1 / 3; align-self: center; }
  }
</style>
