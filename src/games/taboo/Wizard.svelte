<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import CapCount from '../../components/CapCount.svelte';
  import { amountFor, capRule, changeFloor, type Cap, makeLabel } from '../../lib/cap';
  import Triage from '../../components/Triage.svelte';
  import WizardEffort from '../../components/WizardEffort.svelte';
  import PreRunPrivate from '../../components/PreRunPrivate.svelte';
  import MagicWords from '../../components/MagicWords.svelte';
  import WizardRequest from '../../components/WizardRequest.svelte';
  import PackNameField from '../../components/PackNameField.svelte';
  import WizardChanges from '../../components/WizardChanges.svelte';
  import { WizardChanges as Changes } from '../../lib/wizardChanges.svelte';
  import { PackName } from '../../lib/packName.svelte';
  import { remakeAsk, remakeChange, remakeName, sourceBlock, type RemakeSource as Source } from '../../lib/remake';
  import { hasKey, WANTS } from '../../lib/claude';
  import type { TabooCard } from '../../lib/packTypes';
  import { sfx } from '../../lib/sound';
  import { cardId } from './cards';
  import { ShareChoice } from '../../lib/shareChoice.svelte';
  import { CHANGE, FIX, generateCards, MAKE_RANGE, THEME_CHIPS } from './generate';
  import { CardFix } from '../../lib/cardFix.svelte';

  // "🧙 Ask the wizard" on a new pack: what the player wants and a size, then Fizzwick's cards
  // stream into Triage under the pack's name; the kept ones become the pack. `taken` is every word
  // already on the phone.
  let { taken, reviewing = $bindable(false), source = null, onsave }: {
    taken: () => string[];
    reviewing?: boolean;
    /** The pack this one remakes ("Remake" on another game's pack); its line and ✕ are the editor's. */
    source?: Source | null;
    /** `request`: what the player asked for, whole; `share`: what saving shares (stamp the pack with it). */
    /** Saves the pack; what went wrong (no room) keeps the review open and says so. */
    onsave: (name: string, request: string, cards: TabooCard[], share: ShareChoice) => string | void;
  } = $props();

  /** What the player asked Fizzwick for, kept whole while the review is on screen. */
  let theme = $state('');
  const block = $derived(source ? sourceBlock(source, 'taboo') : '');
  /** What is sent as the request: the player's words, or with a source and none typed, a plain ask for a version of it. */
  const ask = $derived(remakeAsk(theme, source, 'taboo'));
  let count = $state<Cap>(null);
  /** What Fizzwick is told for the cap. */
  const amount = $derived(amountFor(count, MAKE_RANGE));
  const name = new PackName();
  /** The review's name field, for "Rename" by Save. */
  let nameField = $state<ReturnType<typeof PackNameField>>();
  let items = $state<TabooCard[]>([]);
  let streaming = $state(false);
  let error = $state('');
  /** Why Save kept nothing (no room on this phone), or ''. */
  let unsaved = $state('');
  let ctrl: AbortController | null = null;
  onDestroy(() => ctrl?.abort());

  /** Keys of the cards dropped on review. */
  let dropped = $state(new Set<string>());
  /** Whether requests on this review carry a private pack's text. */
  const isPrivate = () => share.isPrivate || source?.pack.private === true;
  /** "Ask for changes" on Fizzwick's cards. */
  const changes = new Changes({
    game: remakeChange(CHANGE, () => block), request: () => ask, asked: () => changeFloor(count, items.length), amount: () => amount, avoid: () => taken(),
    items: () => items, setItems: (v) => (items = v), dropped: () => dropped, setDropped: (v) => (dropped = v),
    name: () => name, onItem: () => sfx.tick(), running: (): boolean => streaming || fix.busy, onStart: (n) => { share.runStarts(n); error = ''; }, isPrivate,
  });

  /** "Fix" on Fizzwick's cards: a word is never in two packs. */
  const fix = new CardFix({
    game: FIX, context: () => ({ request: ask, name: name.value, blurb: '', source: block, isPrivate: isPrivate() }), others: () => taken(),
    items: () => items, setItems: (v) => (items = v), dropped: () => dropped, setDropped: (v) => (dropped = v), running: (): boolean => changes.writing,
  });

  /** What saving shares to Community, and whether everything on screen came through a pass (shared only then). */
  const share = new ShareChoice('taboo');
  /** Pre-run Private switch: keeps even prompt #1 private and seeds ShareLine when Triage opens. */
  let prePrivate = $state(false);
  $effect(() => {
    if (reviewing) {
      const on = untrack(() => prePrivate || source?.pack.private === true);
      if (on) untrack(() => (share.isPrivate = true));
    }
  });
  /** `top`: "Top up", exactly that many under the same cap. */
  async function run(top?: number) {
    if (changes.writing) return; // one writer at a time: a change or this run
    const freshRun = items.length === 0;
    const keepPrivate = freshRun && (reviewing ? share.isPrivate : prePrivate || source?.pack.private === true);
    changes.newRun();
    share.runStarts(items.length);
    if (keepPrivate) share.isPrivate = true;
    if (!ask.trim()) return;
    name.begin('wizard', ask, 'My pack');
    if (source) name.seed(remakeName(source, 'taboo'));
    const onName = name.wanted ? (s: string) => name.suggest(s) : undefined;
    reviewing = true;
    error = '';
    streaming = true;
    const c = (ctrl = new AbortController());
    try {
      const avoid = [...items.map((x) => x.word), ...taken()];
      const n = await generateCards({ theme: ask, source: block, amount: top ? amountFor(top, MAKE_RANGE) : amount, avoid, onCard: (x) => { items.push(x); sfx.tick(); }, onName, signal: c.signal, onCut: changes.runCut, isPrivate: isPrivate() });
      if (!c.signal.aborted && n === 0) error = 'No usable cards came back. Try again or ask for something else.';
    } catch (e) {
      error = (e as Error).message;
    } finally {
      if (ctrl === c) { streaming = false; ctrl = null; }
    }
  }

  function cancel() {
    if (changes.busy) return changes.stop();
    if (streaming) { ctrl?.abort(); return; }
    items = [];
    error = '';
    reviewing = false;
    name.reset();
    changes.clear();
  }
</script>

{#if !reviewing && !hasKey()}
  <MagicWords intro={WANTS} />
{:else if !reviewing}
  <form class="stack" onsubmit={(e) => { e.preventDefault(); void run(); }}>
    <WizardRequest id="taboo-request" bind:value={theme} placeholder={source ? 'Anything else? e.g. only the hardest ones' : 'e.g. summer camp memories: activities, camp food, counselors, nothing too niche'} />
    {#if !source}<div class="chips" role="group" aria-label="Ideas">
      {#each THEME_CHIPS as t (t)}
        <button type="button" class="chip" class:on={theme === t} onclick={() => (theme = t)}>{t}</button>
      {/each}
    </div>{/if}
    <PackNameField {name} ahead />
    <CapCount bind:value={count} range={MAKE_RANGE} noun="cards" />
    <WizardEffort />
    <PreRunPrivate checked={prePrivate || source?.pack.private === true} locked={source?.pack.private === true} onchange={(on) => { prePrivate = on; share.isPrivate = on; }} />
    <p class="faint small">Each card comes with its five banned words. You keep the good ones.</p>
    <Button type="submit" size="lg" disabled={!ask.trim()} tip="Fizzwick writes them; you choose which to keep">{makeLabel(count, 'cards')}</Button>
  </form>
{:else}
  <PackNameField {name} bind:this={nameField} />
  {#if error}
    <div class="error" role="alert">
      <p>{error}</p>
      {#if !hasKey()}<MagicWords intro={WANTS} />{:else if !changes.writing}<Button variant="secondary" size="sm" onclick={() => run()}>Try again</Button>{/if}
    </div>
  {/if}
  {#if unsaved}<div class="error" role="alert"><p>{unsaved}</p></div>{/if}
  {#if items.length === 0 && streaming}
    <p class="waiting"><span class="dot" aria-hidden="true"></span> Fizzwick is conjuring your cards…</p>
  {/if}
  <Triage {items} keyOf={cardId} bind:dropped cut={changes.cut} fix={hasKey() ? fix : null} cap={capRule(count)} streaming={changes.writing} stopPutsBack={changes.busy} wizard {share} saveName={name.saved()} onrename={() => nameField?.focus()} onsave={(kept) => { unsaved = onsave(name.saved(), theme, kept, share) || ''; }} oncancel={cancel} onmore={hasKey() ? run : undefined}>
    {#snippet item(c: TabooCard)}<span class="txt"><span class="w">{c.word}</span><span class="b">{c.banned.join(' · ')}</span></span>{/snippet}
    {#snippet below()}<WizardChanges {changes} />{/snippet}
  </Triage>
{/if}

<style>
  .small { font-size: 0.9rem; }
  .chips { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .chip { min-height: 44px; padding: 0 var(--s-4); border-radius: var(--r-pill); border: 1.5px solid var(--line-strong); background: var(--surface); font-weight: 600; }
  .chip.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 22%, var(--surface)); }
  .error { display: flex; flex-direction: column; gap: var(--s-2); align-items: flex-start; padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: color-mix(in srgb, var(--c-bad) 16%, var(--surface)); }
  .waiting { display: flex; align-items: center; gap: var(--s-2); color: var(--text-dim); }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); animation: pulse 1s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.3; transform: scale(0.7); } }
  .txt { display: flex; flex-direction: column; gap: 2px; text-align: left; }
  .w { font-weight: 800; font-family: var(--font-display); }
  .b { font-size: 0.85rem; color: var(--text-faint); }
</style>
