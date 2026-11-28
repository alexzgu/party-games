<script lang="ts" generics="T, A">
  import Button from './Button.svelte';
  import LinkButton from './LinkButton.svelte';
  import { failedLine, PROBLEM_MAX, QUICK_FILLS } from '../lib/fixCards';
  import type { CardFix } from '../lib/cardFix.svelte';

  // Under the cards in Fix mode: what is wrong (optional), a few one-word fills, "Fix 3", and after
  // a fix how it went, with Undo for the whole fix.
  let { fix }: { fix: CardFix<T, A> } = $props();
  const n = $derived(fix.picked.length);
  /** What the last fix did; after one that changed nothing, Undo still puts back the fix before it, and says so. */
  const done = $derived(fix.earlier ? 0 : fix.fixed.length);
  const note = $derived([done ? `Fixed ${done}` : '', failedLine(fix.failed), fix.cut ? 'Fizzwick ran out of room' : ''].filter(Boolean).join(' · '));
</script>

<section class="fix" aria-label="Fix cards">
  <input type="text" bind:value={fix.problem} maxlength={PROBLEM_MAX} placeholder="What's wrong? (optional)" aria-label="What's wrong with them? (optional)" autocomplete="off" enterkeyhint="send" disabled={fix.writing}
    onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void fix.send(); } }} />
  <div class="row">
    <span class="fills">
      {#each QUICK_FILLS as q (q)}<LinkButton onclick={() => (fix.problem = q)} pressed={fix.problem === q} disabled={fix.writing}>{q}</LinkButton>{/each}
    </span>
    <span class="go"><Button size="sm" onclick={() => fix.send()} disabled={!n || fix.writing} tip="Fizzwick rewrites the marked cards; you choose new or old">{fix.busy ? 'Fixing…' : `Fix ${n || ''}`.trim()}</Button></span>
  </div>
  {#if fix.error}<p class="error" role="alert">{fix.error}</p>{/if}
  {#if note && !fix.busy}
    <p class="quiet" role="status">{note}{#if fix.canUndo} · <LinkButton onclick={() => fix.undo()} tip="Puts back every card {fix.earlier ? 'the fix before' : 'this fix'} replaced">{fix.earlier ? 'Undo earlier fix' : 'Undo'}</LinkButton>{/if}</p>
  {/if}
</section>

<style>
  .fix { display: flex; flex-direction: column; gap: var(--s-2); padding-top: var(--s-2); border-top: 1px solid var(--line); }
  .row { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); }
  .fills { display: flex; flex-wrap: wrap; gap: var(--s-1) var(--s-3); font-size: 0.85rem; }
  .go { flex: none; }
  .go :global(.btn) { width: auto; }
  .quiet { margin: 0; color: var(--text-faint); font-size: 0.85rem; line-height: 1.35; }
  .error { margin: 0; color: var(--c-bad); font-weight: 600; font-size: 0.9rem; }
</style>
