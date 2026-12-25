<script lang="ts">
  import Face from '../../components/Face.svelte';
  import { shortNames } from './labels';
  import type { Seat } from './view';

  // A phone's vote: every player in the game as a button with their first name (the whole name
  // where two share one), two to a row, so a full room of twelve fits a small phone without
  // scrolling. `picked` marks this phone's tap; `me` marks the player's own button.
  let { players, picked, me, onpick, disabled = false }: {
    players: readonly Seat[]; picked?: string; me?: string; onpick: (pid: string) => void; disabled?: boolean;
  } = $props();
  const names = $derived(shortNames(players));
</script>

<div class="picker" class:chosen={picked !== undefined} role="group" aria-label="Players">
  {#each players as p (p.pid)}
    <button class:on={picked === p.pid} aria-pressed={picked === p.pid} aria-label="{p.name}{p.pid === me ? ' (you)' : ''}" {disabled}
      onclick={() => onpick(p.pid)}><span><Face name={p.name} />{names.get(p.pid)}</span>{#if p.pid === me}<small>you</small>{/if}</button>
  {/each}
</div>

<style>
  .picker { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s-2); }
  button {
    display: flex; align-items: center; justify-content: center; gap: var(--s-1); min-width: 0; min-height: var(--tap-min); padding: var(--s-1) var(--s-2);
    border: 2px solid var(--line-strong); border-radius: var(--r-md); background: var(--surface); color: var(--text);
    font: 800 1.05rem / 1.1 var(--font-display); cursor: pointer; transition: opacity var(--dur) ease, border-color var(--dur) ease;
  }
  button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { flex: none; color: var(--text-dim); font: 600 0.72rem / 1 var(--font-body); }
  button:focus-visible { outline: 3px solid var(--text); outline-offset: 2px; }
  .chosen button:not(.on) { opacity: 0.72; }
  button.on { border-color: var(--text); background: var(--accent); color: var(--on-accent); }
  button.on small { color: inherit; }
</style>
