<script lang="ts" generics="T">
  import type { Snippet } from 'svelte';
  import Button from './Button.svelte';
  import WizardNote from './WizardNote.svelte';
  import { autoDrop, capHolds, leaveOutLine, overBy, overLine, type CapRule } from '../lib/overCap';

  // Review loop for generated items: everything starts kept; tap to drop the duds.
  // Items stream in while the model is still writing.
  let {
    items,
    keyOf,
    item,
    streaming = false,
    wizard,
    saveLabel = 'Save',
    onsave,
    oncancel,
    onmore,
    dropped = $bindable(new Set<string>()),
    below,
    stopPutsBack = false,
    cap = null,
  }: {
    items: T[];
    keyOf: (t: T) => string;
    item: Snippet<[T]>;
    streaming?: boolean;
    /** Fizzwick wrote these (not a pasted list): the note that he can be wrong shows over them. */
    wizard: boolean;
    /** What the main button says before the count, when a step follows instead of a save. */
    saveLabel?: string;
    onsave: (kept: T[]) => void;
    oncancel: () => void;
    onmore?: () => void;
    /** Keys of the dropped items; bound by a screen that puts marks back (Undo of a change). */
    dropped?: Set<string>;
    /** Shown under the list ("Ask for changes", which hides its box while Fizzwick writes). */
    below?: Snippet;
    /** Stop brings back the list from before (a change), instead of keeping what is written so far. */
    stopPutsBack?: boolean;
    /** The player's cap on Fizzwick's run (none: no cap, or a pasted list): over it, choose what to leave out. */
    cap?: CapRule<T> | null;
  } = $props();
  const kept = $derived(items.filter((t) => !dropped.has(keyOf(t))));
  const over = $derived(cap ? overBy(items, dropped, keyOf, cap) : 0);
  /** "Choose" was tapped: the line counts down what is left to leave out. */
  let choosing = $state(false);
  /** How many items were on screen when "Keep all" was tapped: it holds only until more come. */
  let keptAllAt = $state(-1);
  const capped = $derived(capHolds(over, keptAllAt, items.length));

  function toggle(t: T) {
    const k = keyOf(t);
    const next = new Set(dropped);
    next.has(k) ? next.delete(k) : next.add(k);
    dropped = next;
  }
</script>

<div class="triage">
  <p class="count" aria-live="polite">
    {#if streaming}<span class="dot" aria-hidden="true"></span>{/if}
    <span>{#if streaming}Writing… {/if}<b>{kept.length}</b> kept · {items.length - kept.length} dropped · tap to toggle</span>
  </p>
  {#if wizard && items.length}<WizardNote />{/if}
  <ul class="list">
    {#each items as t (keyOf(t))}
      <li class="pop-in">
        <button class="chip" class:off={dropped.has(keyOf(t))} onclick={() => toggle(t)} aria-pressed={!dropped.has(keyOf(t))}>
          {@render item(t)}
        </button>
      </li>
    {/each}
  </ul>
  {#if below}{@render below()}{/if}
  <div class="actions">
    {#if capped && !streaming && cap}
      <div class="over" role="status">
        <span>{choosing ? leaveOutLine(over) : overLine(items, cap)}</span>
        {#if !choosing}<Button size="sm" variant="secondary" onclick={() => (choosing = true)} tip="Tap the ones to leave out until you are at your cap">Choose</Button>{/if}
        <Button size="sm" variant="secondary" onclick={() => (dropped = autoDrop(items, dropped, keyOf, cap))} tip="Keeps the first ones, his best, up to your cap">Auto</Button>
        <Button size="sm" variant="ghost" onclick={() => (keptAllAt = items.length)} tip="Saves them all this time, past your cap">Keep all</Button>
      </div>
    {/if}
    <Button onclick={() => onsave(kept)} disabled={kept.length === 0 || streaming || capped} size="lg" tip="Keeps these and leaves out the dropped ones">{saveLabel} {kept.length}</Button>
    <div class="row">
      {#if onmore}<Button variant="secondary" onclick={onmore} disabled={streaming} tip="Asks Fizzwick for another batch to add to these">More</Button>{/if}
      <Button variant="ghost" onclick={oncancel} tip={streaming ? (stopPutsBack ? 'Stops Fizzwick and brings back your list as it was' : 'Stops Fizzwick; what is written so far stays') : 'Throws all of these away and goes back'}>{streaming ? 'Stop' : 'Discard all'}</Button>
    </div>
  </div>
</div>

<style>
  .triage { display: flex; flex-direction: column; gap: var(--s-3); }
  .count { color: var(--text-dim); display: flex; align-items: center; gap: var(--s-2); }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); animation: pulse 1s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.3; transform: scale(0.7); } }
  .list { list-style: none; padding: 0; margin: 0; display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .chip { min-height: 44px; padding: var(--s-2) var(--s-4); border-radius: var(--r-md); border: 1.5px solid var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, var(--surface)); text-align: left; transition: all var(--dur-fast) ease; }
  .chip.off { border-color: var(--line); background: transparent; color: var(--text-faint); text-decoration: line-through; }
  .actions { position: sticky; bottom: 0; padding: var(--s-3) 0 calc(var(--safe-bottom) + var(--s-3)); background: linear-gradient(to top, var(--bg) 75%, transparent); display: flex; flex-direction: column; gap: var(--s-2); }
  .row { display: flex; gap: var(--s-2); }
  .over { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-1) var(--s-2); margin-top: calc(-1 * var(--s-2)); padding-top: var(--s-2); background: var(--bg); font-size: 0.9rem; color: var(--text-dim); font-weight: 600; }
  .over span { flex: 1 1 auto; }
</style>
