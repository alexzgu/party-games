<script lang="ts" generics="T">
  import { onDestroy, type Snippet } from 'svelte';
  import Screen from './Screen.svelte';
  import Button from './Button.svelte';
  import CapCount from './CapCount.svelte';
  import { amountFor, capRule, exactly, type Cap, type CapRange } from '../lib/cap';
  import type { CapRule } from '../lib/overCap';
  import Triage from './Triage.svelte';
  import WizardEffort from './WizardEffort.svelte';
  import MagicWords from './MagicWords.svelte';
  import { hasKey, WANTS } from '../lib/claude';
  import { EMPTY_HANDED, type MoreRun } from '../lib/addMore';
  import { ShareChoice, type ShareTarget } from '../lib/shareChoice.svelte';
  import type { PackGameId } from '../app.config';

  // "🧙 Add more", opened from a pack editor in place of it: how many and an optional steer, then
  // the wizard's new items stream into Triage for review; the kept ones go on top of the pack.
  // The game's `ask` builds the request from the pack and what this screen already holds. Saving
  // never publishes (no share line here): the editor's "Share changes" sends the pack, whole.
  let {
    game,
    pack,
    name,
    noun,
    range = null,
    steerHint = 'e.g. more 90s ones, harder',
    initialSteer = '',
    ask,
    keyOf,
    item,
    onadd,
    onclose,
    size,
    cta = '',
    title = '🧙 Add more',
    accent,
    capOf = capRule,
  }: {
    game: PackGameId;
    /** The pack added to, as saved. */
    pack: ShareTarget;
    /** The pack's name, shown on the screen. */
    name: string;
    /** What the items are called, plural ("words", "cards"). */
    noun: string;
    /** The cap control; null when `size` asks instead (Big Board). */
    range?: CapRange | null;
    steerHint?: string;
    /** Optional starting steer text (e.g. "Learn from this round" pre-fills what worked and what got skipped). */
    initialSteer?: string;
    /** Asks the wizard for `count` more, never one of `avoid` (already on this screen); resolves to how many came. */
    ask: (o: MoreRun<T>) => Promise<number>;
    keyOf: (t: T) => string;
    item: Snippet<[T]>;
    /**
     * Saves the kept items into the pack; once saved, it calls `share.added` (which sends nothing).
     * Why they could not be saved, when they could not: the review stays as it is.
     */
    onadd: (kept: T[], share: ShareChoice) => string | void;
    onclose: () => void;
    /** Shown in place of the count stepper. */
    size?: Snippet;
    /** The ask button's words, when not "Conjure N more …". */
    cta?: string;
    /** The screen's title, when not "🧙 Add more" (Snark Tank's "🧙 Fill in stock answers"). */
    title?: string;
    accent?: string;
    /** The review's rule over the cap, for a game with several lists (one list: the cap itself). */
    capOf?: (cap: Cap) => CapRule<T> | null;
  } = $props();

  // svelte-ignore state_referenced_locally
  let count = $state<Cap>(range ? null : 1);
  /** What Fizzwick is told for the cap (no cap control: exactly the count, which the game's own ask sets). */
  const amount = $derived(range ? amountFor(count, range) : exactly(count ?? 1));
  // svelte-ignore state_referenced_locally
  let steer = $state(initialSteer);
  let phase = $state<'form' | 'review'>('form');
  let items = $state<T[]>([]);
  let streaming = $state(false);
  let error = $state('');
  /** The last reply was cut off by the token limit. */
  let cut = $state(false);
  let unsaved = $state('');
  let ctrl: AbortController | null = null;
  const keyed = $derived(hasKey());
  onDestroy(() => ctrl?.abort());

  /** Whether every run behind the items on screen went through a pass (the pass rule `share.added` applies). */
  // svelte-ignore state_referenced_locally
  const share = new ShareChoice(game, { target: () => pack });

  /** `top`: "Top up", exactly that many under the same cap. */
  async function run(top?: number) {
    share.runStarts(items.length);
    error = '';
    cut = false;
    streaming = true;
    phase = 'review';
    ctrl?.abort();
    const c = (ctrl = new AbortController());
    try {
      const a = top && range ? amountFor(top, range) : amount;
      const isPrivate = share.isPrivate || share.target?.private === true || pack.private === true;
      const n = await ask({ count, amount: a, steer, avoid: $state.snapshot(items) as T[], signal: c.signal, onItem: (t) => items.push(t), onCut: () => (cut = true), isPrivate });
      if (!c.signal.aborted && n === 0) error = EMPTY_HANDED;
    } catch (e) {
      error = (e as Error).message;
    } finally {
      if (ctrl === c) { streaming = false; ctrl = null; }
    }
  }

  function cancel() {
    if (streaming) { ctrl?.abort(); streaming = false; return; }
    items = [];
    error = '';
    cut = false;
    phase = 'form';
  }

  function leave() {
    ctrl?.abort();
    onclose();
  }
</script>

<Screen {title} {accent} onback={leave} backLabel="Back to the pack">
  <p class="to">To “{name}”</p>
  {#if phase === 'form' && !keyed}
    <MagicWords intro={WANTS} />
  {:else if phase === 'form'}
    <form class="stack" onsubmit={(e) => { e.preventDefault(); void run(); }}>
      {#if size}{@render size()}{:else if range}
        <CapCount bind:value={count} {range} noun={noun} />
      {/if}
      <label class="field">
        <span class="lbl">Anything to steer him? (optional)</span>
        <input type="text" placeholder={steerHint} bind:value={steer} maxlength="120" autocomplete="off" enterkeyhint="go" />
      </label>
      <WizardEffort shares={false} />
      <Button type="submit" size="lg" tip="Fizzwick writes them; you choose which to keep">{cta || (count === null ? `✨ More ${noun}` : `✨ Up to ${count} more`)}</Button>
    </form>
  {:else}
    {#if error}
      <div class="error" role="alert">
        <p>{error}</p>
        <!-- A refused pass leaves the phone without the wizard: the words come back here, then Try again. -->
        {#if !keyed}<MagicWords intro={WANTS} />{:else if !streaming}<Button size="sm" variant="secondary" onclick={() => run()}>Try again</Button>{/if}
      </div>
    {/if}
    {#if streaming && items.length === 0}
      <p class="waiting"><span class="dot" aria-hidden="true"></span> Fizzwick is conjuring more {noun}…</p>
    {/if}
    {#if unsaved}<div class="error" role="alert"><p>{unsaved}</p></div>{/if}
    <Triage {items} {keyOf} {streaming} {cut} cap={range ? capOf(count) : null} wizard onsave={(kept: T[]) => { unsaved = onadd(kept, share) || ''; }} oncancel={cancel} onmore={range && keyed ? run : undefined} {item} />
  {/if}
</Screen>

<style>
  .to { margin: 0; color: var(--text-dim); font-weight: 600; }
  .field { display: flex; flex-direction: column; gap: var(--s-1); }
  .lbl { font-weight: 600; color: var(--text-dim); font-size: 0.92rem; }
  .error {
    display: flex; flex-direction: column; align-items: flex-start; gap: var(--s-2); padding: var(--s-3) var(--s-4);
    border-radius: var(--r-md); background: color-mix(in srgb, var(--c-bad) 16%, var(--surface));
  }
  .error p { margin: 0; }
  .waiting { display: flex; align-items: center; gap: var(--s-2); color: var(--text-dim); margin: 0; }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); animation: pulse 1s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.3; transform: scale(0.7); } }
</style>
