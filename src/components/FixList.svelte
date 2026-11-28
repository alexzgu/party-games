<script lang="ts" generics="T, A">
  import type { Snippet } from 'svelte';
  import LinkButton from './LinkButton.svelte';
  import type { CardFix } from '../lib/cardFix.svelte';

  // The cards in Fix mode: a tap marks one (accent outline); a card the last fix replaced shows its
  // new version with the other struck through under it, and "New" / "Old" to keep either.
  let { items, keyOf, item, fix, dropped = new Set<string>() }: {
    items: T[];
    keyOf: (t: T) => string;
    item: Snippet<[T]>;
    fix: CardFix<T, A>;
    /** The review's dropped marks, shown as on the review. */
    dropped?: Set<string>;
  } = $props();
</script>

<ul class="list">
  {#each items as t (keyOf(t))}
    {@const f = fix.fixOf(t)}
    <li class="pop-in" class:fixed={!!f}>
      <button class="chip" class:off={dropped.has(keyOf(t))} class:picked={fix.isPicked(t)} onclick={() => fix.toggle(t)} aria-pressed={fix.isPicked(t)} disabled={fix.writing}>
        {@render item(t)}
        {#if f}<s class="was">{@render item(f.keepNew ? f.old : f.neu)}</s>{/if}
      </button>
      {#if f}
        <span class="keep" role="group" aria-label="Keep">
          <LinkButton onclick={() => fix.keep(f, true)} pressed={f.keepNew} tip="Keeps Fizzwick's new one">New</LinkButton>
          <LinkButton onclick={() => fix.keep(f, false)} pressed={!f.keepNew} tip="Keeps the card as it was">Old</LinkButton>
        </span>
      {/if}
    </li>
  {/each}
</ul>

<style>
  .list { list-style: none; padding: 0; margin: 0; display: flex; flex-wrap: wrap; gap: var(--s-2); }
  li.fixed { display: flex; align-items: center; gap: var(--s-2); flex-basis: 100%; }
  .chip { min-height: 44px; padding: var(--s-2) var(--s-4); border-radius: var(--r-md); border: 1.5px solid var(--line);
    background: var(--surface); text-align: left; transition: all var(--dur-fast) ease; display: flex; flex-direction: column; gap: 2px; }
  .chip:disabled { opacity: 1; }
  .chip.off { color: var(--text-faint); text-decoration: line-through; }
  .chip.picked { border-color: var(--accent); outline: 2px solid var(--accent); outline-offset: 1px;
    background: color-mix(in srgb, var(--accent) 14%, var(--surface)); }
  li.fixed .chip { flex: 1 1 auto; border-color: var(--accent); }
  .was { color: var(--text-faint); font-size: 0.85em; }
  .keep { display: flex; gap: var(--s-2); font-size: 0.85rem; flex: none; }
</style>
