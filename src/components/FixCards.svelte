<script lang="ts" generics="T, A">
  import type { Snippet } from 'svelte';
  import Screen from './Screen.svelte';
  import Button from './Button.svelte';
  import MagicWords from './MagicWords.svelte';
  import WizardEffort from './WizardEffort.svelte';
  import FixList from './FixList.svelte';
  import FixBox from './FixBox.svelte';
  import { CardFix } from '../lib/cardFix.svelte';
  import { hasKey, WANTS } from '../lib/claude';
  import { sameCards, type FixContext, type FixGame } from '../lib/fixCards';
  import type { PackGameId } from '../app.config';

  // "🧙 Fix", opened from a saved pack's editor in place of it (as Add more is): the pack's cards,
  // tap the ones to fix, say what is wrong, and Fizzwick rewrites just those; each shows new and
  // old. Save hands the whole list back, replacements in place, and the editor saves it the way it
  // saves any edit. Nothing changes until then.
  let { name, cards, keyOf, item, game, context, others = () => [], onsave, onclose, accent, initialPicked, initialProblem, packGame, packId = '' }: {
    /** The pack's name, shown on the screen. */
    name: string;
    /** The pack's cards in its own order. */
    cards: T[];
    keyOf: (t: T) => string;
    item: Snippet<[T]>;
    game: FixGame<T, A>;
    context: () => FixContext;
    /** Other packs' items, for games whose items are unique across packs. */
    others?: () => A[];
    /** The list to save; why it could not be saved, when it could not (the screen stays). */
    onsave: (cards: T[]) => string | void;
    onclose: () => void;
    accent?: string;
    /** Optional card keys to pre-select on open (capped by `fix.max`). */
    initialPicked?: string[];
    /** Optional starting "What's wrong?" text. */
    initialProblem?: string;
    /** The saved pack's game and id (none for one not saved yet): a fix re-reads its live Private mark when sent. */
    packGame?: PackGameId;
    packId?: string;
  } = $props();

  // svelte-ignore state_referenced_locally
  let list = $state<T[]>(cards.slice());
  let unsaved = $state('');
  // svelte-ignore state_referenced_locally
  const fix = new CardFix<T, A>({
    game, context, others, items: () => list, setItems: (v) => (list = v),
    pack: () => (packGame && packId ? { game: packGame, id: packId } : undefined),
  });
  fix.on = true;
  // svelte-ignore state_referenced_locally
  if (initialPicked?.length || initialProblem) fix.prefill(initialPicked, initialProblem);
  /** Save is offered once the list differs from the pack as saved, in what the cards say (a replacement may keep its card's key). */
  // svelte-ignore state_referenced_locally
  const start = cards.slice();
  const changed = $derived(!sameCards(game, list, start));

  function leave() {
    fix.stop();
    onclose();
  }
</script>

<Screen title="🧙 Fix" {accent} onback={leave} backLabel="Back to the pack">
  <p class="to">In “{name}” · <b>{fix.picked.length}</b> picked · tap the ones to fix</p>
  {#if !hasKey()}
    <MagicWords intro={WANTS} />
  {:else}
    <FixList items={list} {keyOf} {item} {fix} />
    <FixBox {fix} />
    <WizardEffort />
    {#if unsaved}<p class="error" role="alert">{unsaved}</p>{/if}
  {/if}
  {#snippet actions()}
    {#if fix.busy}
      <Button size="lg" variant="secondary" onclick={() => fix.stop()} tip="Stops Fizzwick; your cards stay as they were">Stop</Button>
    {:else}
      <Button size="lg" onclick={() => { unsaved = onsave($state.snapshot(list) as T[]) || ''; }} disabled={!changed} tip="Saves the pack with the cards you kept">Save</Button>
    {/if}
  {/snippet}
</Screen>

<style>
  .to { margin: 0; color: var(--text-dim); font-weight: 600; }
  .error { margin: 0; color: var(--c-bad); font-weight: 600; }
</style>
