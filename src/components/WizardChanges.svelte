<script lang="ts" generics="T, A, S">
  import Button from './Button.svelte';
  import { hasKey } from '../lib/claude';
  import { CHANGE_MAX } from '../lib/wizardChange';
  import type { Changes } from '../lib/wizardChanges.svelte';

  // "Ask for changes" under the review of a pack Fizzwick just made, in every game: a short
  // thread (the request, then each change and what came of it), the box, "Change" and "Undo".
  // Needs the wizard on this phone, like "More", and a new pack made from a request. The box
  // waits while Fizzwick writes; the thread stays.
  let { changes }: { changes: Changes<T, A, S> } = $props();

  /** Only the latest change shows in full; older ones fold away so Save stays on screen. */
  const SHOWN = 1;
  /** Changes people ask for most, one tap each (Undo is beside the box after). */
  const QUICK = ['Funnier', 'Easier', 'Harder', 'More surprising', 'Shorter'];
  const older = $derived(changes.thread.slice(0, -SHOWN));
  const recent = $derived(changes.thread.slice(-SHOWN));
</script>

{#if hasKey() && changes.offered}
  <section class="change" aria-label="Ask for changes">
    {#if changes.thread.length}
      <ol class="thread">
        <li class="you req" title={changes.request}>{changes.request}</li>
        {#if older.length}
          <li class="older">
            <details>
              <summary>{older.length} earlier {older.length === 1 ? 'change' : 'changes'}</summary>
              <ol>
                {#each older as e, i (i)}<li class="you">{e.ask}</li><li class="fizz">🧙 {e.result}</li>{/each}
              </ol>
            </details>
          </li>
        {/if}
        {#each recent as e, i (i)}<li class="you">{e.ask}</li><li class="fizz">🧙 {e.result}</li>{/each}
      </ol>
    {/if}
    {#if changes.error}<p class="error" role="alert">{changes.error}</p>{/if}
    {#if !changes.writing}
    <label class="lbl" for="wizard-change">Want it different?</label>
    <textarea id="wizard-change" bind:value={changes.draft} rows="1" maxlength={CHANGE_MAX} placeholder="e.g. only the ones from France" enterkeyhint="enter" autocomplete="off" autocapitalize="sentences"></textarea>
    {#if !changes.draft.trim()}
      <div class="quick" role="group" aria-label="Quick changes">
        {#each QUICK as q (q)}<button type="button" onclick={() => changes.ask(q)} data-tip="Fizzwick writes the list again: {q.toLowerCase()}. You can undo it">{q}</button>{/each}
      </div>
    {/if}
    <div class="row">
      <Button variant="secondary" size="sm" onclick={() => changes.ask(changes.draft)} disabled={!changes.draft.trim() || changes.writing} tip="Fizzwick writes the whole list again with your change; you can undo it">Change</Button>
      {#if changes.canUndo}<Button variant="ghost" size="sm" onclick={() => changes.undo()} tip="Brings back the list as it was before the last change">Undo</Button>{/if}
    </div>
    {/if}
  </section>
{/if}

<style>
  .change { display: flex; flex-direction: column; gap: var(--s-2); padding-top: var(--s-2); border-top: 1px solid var(--line); }
  .thread, .thread ol { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; font-size: 0.9rem; }
  .you { align-self: flex-end; max-width: 85%; padding: 4px 10px; border-radius: var(--r-md); background: var(--surface-hi); }
  .req { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .fizz { align-self: flex-start; color: var(--text-dim); }
  .older summary { color: var(--text-faint); cursor: pointer; }
  .older details[open] summary { margin-bottom: 4px; }
  .error { margin: 0; color: var(--c-bad); font-weight: 600; font-size: 0.9rem; }
  .lbl { font-weight: 600; color: var(--text-dim); }
  textarea { min-height: max(var(--tap-min), calc(1lh + 2 * var(--s-3))); /* Compact spacing never takes it under a tappable height */ max-height: calc(4lh + 2 * var(--s-3)); field-sizing: content; overflow-y: auto; resize: none; line-height: 1.35; }
  .quick { display: flex; gap: var(--s-2); overflow-x: auto; scrollbar-width: none; }
  .quick button { flex: none; min-height: 44px; padding: 0 var(--s-3); border: 1.5px solid var(--line-strong); border-radius: var(--r-pill); background: transparent; color: var(--text-dim); font-weight: 600; font-size: 0.92rem; }
  .quick button:active { background: var(--surface-hi); }
  .row { display: flex; gap: var(--s-2); }
</style>
