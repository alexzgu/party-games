<script lang="ts">
  import type { Snippet } from 'svelte';
  import { spot } from '../../lib/cards/fly';
  import Avatar from '../room/Avatar.svelte';
  import PlayingCard from './PlayingCard.svelte';

  // A player at a card table: emoji, name, the backs of the cards they hold and a word on what they
  // are doing. `turn`: lit up. With `onpick` it is a button (Go Fish: whom to ask).
  let { pid, name, short = name, color, cards, note = '', turn = false, dim = false, away = false, size = 'md', picked, onpick, disabled = false, extra }: {
    /** Marks where this player sits, for what comes and goes (lib/cards/fly.ts). */ pid?: string;
    name: string; /** What a small seat shows. */ short?: string; color: number; cards?: number; note?: string; turn?: boolean; dim?: boolean; away?: boolean; size?: 'md' | 'lg';
    picked?: boolean; onpick?: () => void; disabled?: boolean; extra?: Snippet;
  } = $props();
  const seat = $derived(pid ? `seat:${pid}` : undefined);
  const STACK = $derived(size === 'lg' ? 7 : 3);
</script>

{#snippet body()}
  <span class="top"><Avatar {name} {color} size={size === 'lg' ? 40 : 28} dim={away} /><b title={short === name ? undefined : name}>{short}</b></span>
  {#if cards !== undefined}
    <span class="held" role="img" aria-label="{cards} {cards === 1 ? 'card' : 'cards'}">
      <span class="pile" aria-hidden="true" use:spot={cards ? seat : undefined}>{#each Array.from({ length: Math.min(cards, STACK) }) as _, i (i)}<PlayingCard size="sm" />{/each}</span><strong>{cards}</strong>
    </span>
  {/if}
  {@render extra?.()}
  {#if note}{#key note}<span class="note">{note}</span>{/key}{/if}
{/snippet}

{#if onpick}
  <button type="button" class="seat {size}" class:turn class:dim class:picked aria-pressed={!!picked} {disabled} use:spot={seat} onclick={onpick}>{@render body()}</button>
{:else}<div class="seat {size}" class:turn class:dim use:spot={seat}>{@render body()}</div>{/if}

<style>
  .seat {
    display: grid; justify-items: center; align-content: start; gap: 3px; min-width: 0; padding: 6px 8px; border: 2px solid transparent; border-radius: var(--r-md);
    background: var(--felt-chip); color: var(--felt-text); text-align: center; transition: border-color var(--dur) ease, box-shadow var(--dur) ease, opacity var(--dur) ease;
  }
  /* On a phone: the emoji and the cards side by side, the name under both. */
  .md { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; align-content: start; gap: 2px 5px; padding: 5px 4px; }
  .md .top { display: contents; }
  .md b { order: 1; flex: 1 0 100%; }
  .md .note { order: 3; flex: 1 0 100%; }
  .md > :global(.money), .md > :global(.books), .md > :global(.seat-letters) { order: 2; }
  b { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.86rem; line-height: 1.2; }
  .held { display: inline-flex; align-items: center; gap: 5px; --card-w-sm: 17px; }
  .pile { display: flex; }
  .pile > :global(.card + .card) { margin-left: -11px; }
  strong { font: 800 1rem/1 var(--font-display); }
  .note { font-size: max(min(var(--text-floor), calc(0.78rem / var(--text-scale))), 0.78rem); font-weight: 700; color: var(--felt-dim); line-height: 1.15; }
  .note { animation: said 260ms var(--ease-spring); }
  @keyframes said { from { scale: 0.5; opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .note { animation: none; } }
  .turn { border-color: var(--felt-turn); box-shadow: 0 0 18px color-mix(in srgb, var(--felt-turn) 50%, transparent); }
  .turn .note { color: var(--felt-turn); }
  .dim { opacity: 0.55; }
  /* A short phone with a full table: everything a size down. */
  @media (max-height: 640px) {
    .md { gap: 1px 4px; padding: 3px 2px; border-radius: var(--r-sm); }
    .md :global(.avatar) { --size: 22px !important; }
    .md b { font-size: max(min(var(--text-floor), calc(0.78rem / var(--text-scale))), 0.78rem); line-height: 1.1; }
    .md .pile > :global(.card + .card) { display: none; }
    .md .held { --card-w-sm: 13px; gap: 3px; }
    .md strong { font-size: 0.92rem; }
  }
  button.seat { min-height: var(--tap-min); border-color: color-mix(in srgb, var(--felt-text) 35%, transparent); cursor: pointer; font-family: inherit; }
  button.seat:disabled { cursor: default; opacity: 0.5; }
  button.picked { border-color: var(--felt-turn); background: color-mix(in srgb, var(--felt-turn) 26%, var(--felt-chip)); }
  .lg { padding: 8px 14px; gap: 5px; background: var(--felt-seat); border-color: color-mix(in srgb, var(--felt-text) 18%, transparent); box-shadow: 0 6px 16px rgb(0 0 0 / 0.4); }
  .lg.turn { border-color: var(--felt-turn); box-shadow: 0 0 22px color-mix(in srgb, var(--felt-turn) 55%, transparent); }
  .lg.dim { opacity: 1; }
  .lg.dim > * { opacity: 0.5; }
  .lg .top { display: flex; align-items: center; gap: 8px; }
  .lg b { font-size: clamp(0.95rem, calc(1.35vw * var(--text-scale)), 1.25rem); white-space: normal; overflow-wrap: anywhere; text-align: left; }
  .lg .held { --card-w-sm: 28px; gap: 8px; }
  .lg .pile > :global(.card + .card) { margin-left: -17px; }
  .lg strong { font-size: 1.35rem; }
  .lg .note { font-size: 0.95rem; }
</style>
