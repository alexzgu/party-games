<script lang="ts">
  // "Make a pack": paste a list, or tell Fizzwick what you want and watch cards stream in → name
  // the pack and review in Triage → save as a new pack or add to one of yours → add more, avoiding
  // every card there.
  import { onDestroy } from 'svelte';
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import ImportPackButton from '../../components/ImportPackButton.svelte';
  import CapCount from '../../components/CapCount.svelte';
  import { amountFor, capRule, changeFloor, type Cap, makeLabel } from '../../lib/cap';
  import Triage from '../../components/Triage.svelte';
  import PasteList from '../../components/PasteList.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import WizardEffort from '../../components/WizardEffort.svelte';
  import PreRunPrivate from '../../components/PreRunPrivate.svelte';
  import { hasKey, WANTS } from '../../lib/claude';
  import MagicWords from '../../components/MagicWords.svelte';
  import WizardRequest from '../../components/WizardRequest.svelte';
  import PackNameField from '../../components/PackNameField.svelte';
  import WizardChanges from '../../components/WizardChanges.svelte';
  import RemakeSource from '../../components/RemakeSource.svelte';
  import { WizardChanges as Changes } from '../../lib/wizardChanges.svelte';
  import { PackName } from '../../lib/packName.svelte';
  import { remakeAsk, remakeMade, remakeChange, remakeName, remakeOpen, sourceBlock } from '../../lib/remake';
  import { route } from '../../lib/router.svelte';
  import { customSpectra, spectrumPacks } from '../../lib/packs/dial';
  import { slugify } from '../../lib/packTypes';
  import type { Spectrum, SpectrumPack } from '../../lib/packTypes';
  import { CHANGE, FIX, generatePairs, MAKE_RANGE, parsePastedPairs, THEME_CHIPS } from './generate';
  import { CardFix } from '../../lib/cardFix.svelte';
  import { cardId } from './state';
  import { selectPack } from './persist';
  import { ShareChoice } from '../../lib/shareChoice.svelte';
  import ShareLine from '../../components/ShareLine.svelte';
  import { listedPack, NO_ROOM, packPayload } from '../../lib/packfile';

  let { onback, onuse, initial = [] }: { onback: () => void; onuse: (packId: string) => void; initial?: Spectrum[] } = $props();

  type Step = 'theme' | 'review' | 'save' | 'saved';
  // svelte-ignore state_referenced_locally
  let step = $state<Step>(initial.length ? 'review' : 'theme');
  /** What the player asked Fizzwick for, kept whole while the review is on screen. */
  let theme = $state('');
  /** The pack this one remakes ("Remake" on another game's pack), until the player detaches it. */
  // svelte-ignore state_referenced_locally
  const opened = remakeOpen(route.params, 'dial', !initial.length);
  let source = $state(opened.source);
  /** The address named a pack that cannot be found: one quiet line says so, until dismissed. */
  let gone = $state(opened.gone);
  const block = $derived(source ? sourceBlock(source, 'dial') : '');
  /** What is sent as the request: the player's words, or with a source and none typed, a plain ask for a version of it. */
  const ask = $derived(remakeAsk(theme, source, 'dial'));
  // svelte-ignore state_referenced_locally
  let items = $state<Spectrum[]>(initial.slice());
  let count = $state<Cap>(null);
  /** What Fizzwick is told for the cap. */
  const amount = $derived(amountFor(count, MAKE_RANGE));
  let batch = $state(0); // remounts Triage so each new batch starts all-kept
  let streaming = $state(false);
  let error = $state('');
  /** The last save found no room: the review or the save step stays, saying so. */
  let unsaved = $state('');
  let kept = $state<Spectrum[]>([]);
  /** A new pack's name: on the review screen for Fizzwick's cards, and on the save step. */
  const packName = new PackName();
  /** The review's name field, for "Rename" by Save. */
  let nameField = $state<ReturnType<typeof PackNameField>>();
  // Cards handed in for review are Fizzwick's: the name field starts with a name.
  // svelte-ignore state_referenced_locally
  if (initial.length) packName.begin('wizard', '', 'My pack');
  let savedPack = $state<SpectrumPack | null>(null);
  let controller: AbortController | null = null;
  onDestroy(() => controller?.abort());

  const MODES = [{ value: 'paste' as const, label: 'Paste', tip: 'Type or paste your own, one per line' }, { value: 'claude' as const, label: '🧙 Wizard', tip: 'Fizzwick writes cards from what you ask for' }];
  // svelte-ignore state_referenced_locally
  let mode = $state<'paste' | 'claude'>(hasKey() || initial.length || source ? 'claude' : 'paste');
  let pasteText = $state('');
  let note = $state('');

  /** Keys of the cards dropped on review. */
  let dropped = $state(new Set<string>());
  /** Whether requests on this review carry a private pack's text. */
  const isPrivate = () => share.isPrivate || savedPack?.private === true || source?.pack.private === true;
  /** "Ask for changes" on Fizzwick's cards. */
  const changes = new Changes({
    game: remakeChange(CHANGE, () => block), request: () => ask, asked: () => changeFloor(count, items.length), amount: () => amount, avoid: () => allCards(),
    items: () => items, setItems: (v) => (items = v), dropped: () => dropped, setDropped: (v) => (dropped = v),
    name: () => (savedPack ? null : packName), running: (): boolean => streaming || fix.busy, onStart: (n) => { share.runStarts(n); error = ''; }, isPrivate,
  });

  /** Every card on the phone: a scale is never in two packs. */
  const allCards = (): Spectrum[] => spectrumPacks().flatMap((p) => p.cards);

  /** "Fix" on Fizzwick's cards: a scale is never in two packs. */
  const fix = new CardFix({
    game: FIX, context: () => ({ request: ask, name: savedPack?.name ?? packName.value, blurb: savedPack?.blurb ?? '', about: savedPack?.about, source: block, isPrivate: isPrivate() }), others: () => allCards(),
    items: () => items, setItems: (v) => (items = v), dropped: () => dropped, setDropped: (v) => (dropped = v), running: (): boolean => changes.writing,
  });

  /** A new list on review: no marks, no changes. */
  function fresh() {
    batch++;
    dropped = new Set();
    changes.clear();
  }

  function pasted(list: Spectrum[], skipped: string) {
    packName.begin('paste', '', ''); // a pasted list is a new pack: a name typed for another is forgotten
    theme = '';
    items = list;
    note = skipped;
    error = '';
    fresh();
    step = 'review';
  }

  function pasteMore() {
    pasteText = '';
    mode = 'paste';
    step = 'theme';
  }

  const mine = $derived(step === 'save' ? customSpectra.all() : []);

  /**
   * What saving shares to Community, and whether everything the wizard put on screen came through a
   * pass (shared only then: pasted cards never were). Its line shows above Save: on the review when
   * adding to the pack just saved, else on the save step, for whichever pack the cards go to.
   */
  const share = new ShareChoice('dial', { target: () => savedPack, wizard: () => mode === 'claude' });
  /** Pre-run Private switch: keeps even prompt #1 private and carries into ShareLine on Save. */
  let prePrivate = $state(false);
  /** `top`: "Top up", exactly that many under the same cap. */
  async function run(avoid: Spectrum[], top?: number) {
    if (changes.writing) return; // one writer at a time: a change or this run
    const freshRun = items.length === 0;
    const keepPrivate = freshRun && !savedPack && (share.isPrivate || prePrivate || source?.pack.private === true);
    changes.newRun();
    share.runStarts(items.length);
    if (keepPrivate) share.isPrivate = true;
    error = '';
    streaming = true;
    controller = new AbortController();
    avoid = [...new Map([...avoid, ...allCards()].map((c) => [cardId(c), c])).values()];
    // A new pack gets a name; cards added to the pack just saved need none.
    if (!savedPack) packName.begin('wizard', ask, 'My pack');
    if (!savedPack && source) packName.seed(remakeName(source, 'dial'));
    const onName = !savedPack && packName.wanted ? (s: string) => packName.suggest(s) : undefined;
    try {
      await generatePairs({
        theme: ask,
        amount: top ? amountFor(top, MAKE_RANGE) : amount,
        source: block,
        avoid,
        onName,
        onCut: changes.runCut,
        signal: controller.signal,
        isPrivate: isPrivate(),
        taken: items.map(cardId), // what is on screen: never handed over again, never counted
        onPair: (c) => (items = [...items, c]),
      });
    } catch (e) {
      error = (e as Error).message;
    } finally {
      streaming = false;
      controller = null;
    }
  }

  function startFresh(t: string) {
    theme = t;
    items = [];
    fresh();
    step = 'review';
    void run(savedPack?.cards ?? []);
  }

  function more(top?: number) {
    void run([...(savedPack?.cards ?? []), ...items], top);
  }

  function moreLikeSaved() {
    if (!savedPack) return;
    mode = 'claude';
    items = [];
    fresh();
    step = 'review';
    void run(savedPack.cards);
  }

  function cancel() {
    if (changes.busy) return changes.stop();
    if (streaming) { controller?.abort(); return; }
    items = [];
    unsaved = '';
    changes.clear();
    step = savedPack ? 'saved' : 'theme';
    packName.reset();
  }

  function onsave(k: Spectrum[]) {
    kept = k;
    unsaved = '';
    if (savedPack) { addTo(savedPack); return; }
    if (mode === 'paste') packName.begin('paste', '', 'My pack');
    step = 'save';
  }

  function merge(a: Spectrum[], b: Spectrum[]): Spectrum[] {
    const have = new Set(a.map(cardId));
    return [...a, ...b.filter((c) => !have.has(cardId(c)))];
  }

  function saveNew() {
    const name = packName.saved();
    const described = mode === 'paste' ? { blurb: 'Pasted list' } : remakeMade('dial', source ? theme : theme || name, source);
    const pack = share.stamp<SpectrumPack>({ id: `my-${slugify(name)}-${Date.now().toString(36)}`, name, ...described, cards: kept, custom: true });
    finish(pack, true);
  }

  /**
   * Adds the cards to `p`: the pack just saved, or one picked on the save step. It keeps its own
   * marks and description and is never sent from here (ShareChoice `added`); its editor offers
   * "Share changes".
   */
  function addTo(p: SpectrumPack) {
    finish({ ...p, cards: merge(p.cards, kept) }, false);
  }

  function finish(pack: SpectrumPack, made: boolean) {
    // A save that found no room saves and shares nothing: this step stays with its cards.
    if (!customSpectra.put(pack)) { unsaved = NO_ROOM; return; }
    unsaved = '';
    // A new pack the wizard made goes to the Community library; one added to never does from here.
    if (made) void share.saved(pack.id);
    else share.added(pack.id);
    selectPack(pack.id);
    savedPack = customSpectra.all().find((x) => x.id === pack.id) ?? pack;
    items = [];
    step = 'saved';
  }
</script>

{#snippet savedActions()}
  <Button size="lg" onclick={() => savedPack && onuse(savedPack.id)} tip="Back to setup, with this pack picked">Use now</Button>
  {#if hasKey()}
    <Button variant="secondary" onclick={moreLikeSaved} tip="Fizzwick writes more cards to add to this pack">Add more</Button>
  {:else}
    <Button variant="secondary" onclick={pasteMore} tip="Add another list of cards to this pack">Paste more</Button>
  {/if}
{/snippet}

<Screen title="Make a pack" accent="var(--c-dial)" {onback} backLabel="Back to setup" actions={step === 'saved' ? savedActions : undefined}>
  {#if step === 'theme'}
    {#if !source}
      <Segmented label="How to make it" options={MODES} bind:value={mode} />
      <ImportPackButton game="dial" onimported={([id]) => { if (id) { selectPack(id); onuse(id); } }} />
    {/if}
    {#if savedPack}<p class="muted">Adding to <b>{savedPack.name}</b></p>{/if}
    <RemakeSource {source} bind:gone ondetach={() => (source = null)} />
  {/if}
  {#if step === 'theme' && mode === 'paste' && !source}
    <PasteList submit="Review cards" label="One per line: Left | Right" placeholder={'Cold | Hot\nUnderrated | Overrated\nCheap | Expensive'}
      parse={(t) => parsePastedPairs(t, savedPack?.cards ?? [])} onadd={pasted} bind:text={pasteText} />
  {:else if step === 'theme' && !hasKey()}
    <MagicWords intro={WANTS} />
  {:else if step === 'theme'}
    <form class="stack" onsubmit={(e) => { e.preventDefault(); startFresh(theme); }}>
      <WizardRequest id="dial-request" bind:value={theme} placeholder={source ? 'Anything else? e.g. only the hardest ones' : 'e.g. food and cooking scales that would start arguments at a dinner party'} />
      <CapCount bind:value={count} range={MAKE_RANGE} noun="cards" />
      {#if !savedPack}<PackNameField name={packName} ahead />{/if}
      <WizardEffort shares={!savedPack} />
      {#if !savedPack}<PreRunPrivate checked={prePrivate || source?.pack.private === true} locked={source?.pack.private === true} onchange={(on) => { prePrivate = on; share.isPrivate = on; }} />{/if}
      <p class="faint small">Fizzwick writes as many good ones as he can{count === null ? '' : `, up to ${count} cards`}. You keep the best.</p>
      <Button type="submit" size="lg" tip="Fizzwick writes them; you choose which to keep">{makeLabel(count, 'cards')}</Button>
    </form>
    {#if !source}<div class="chips" aria-label="Ideas">
      {#each THEME_CHIPS as c (c)}
        <button class="chip" onclick={() => startFresh(c)} data-tip="Asks Fizzwick for cards about this right away">{c}</button>
      {/each}
    </div>{/if}
  {:else if step === 'review'}
    {#if mode === 'paste'}
      <p class="muted">Your list. Tap a card to drop it.</p>
      {#if note}<p class="faint note">{note}</p>{/if}
    {:else}
      {#if savedPack}
        <p class="muted">Adding to <b>{savedPack.name}</b>. Tap a card to drop it.</p>
      {:else}
        <PackNameField name={packName} bind:this={nameField} />
        <p class="muted">Tap a card to drop it.</p>
      {/if}
    {/if}
    {#if error}<p class="err" role="alert">{error}</p>{/if}
    {#if unsaved}<p class="err" role="alert">{unsaved}</p>{/if}
    {#if error && !changes.writing && items.length === 0}
      <div class="stack">
        <Button size="lg" onclick={() => void run(savedPack?.cards ?? [])}>Try again</Button>
        <Button variant="ghost" onclick={cancel}>Back</Button>
      </div>
    {:else}
    {#key batch}
      <Triage {items} keyOf={cardId} bind:dropped cut={changes.cut} fix={mode === 'claude' && hasKey() ? fix : null} cap={mode === 'claude' ? capRule(count) : null} streaming={changes.writing} stopPutsBack={changes.busy} wizard={mode === 'claude'} saveLabel={savedPack ? 'Save' : 'Continue with'} saveName={mode === 'claude' && !savedPack ? packName.saved() : undefined} onrename={() => nameField?.focus()} {onsave} oncancel={cancel} onmore={mode === 'claude' ? more : undefined}>
        {#snippet item(c: Spectrum)}<span class="pair">{c.left} <span class="sep" aria-label="to">↔</span> {c.right}</span>{/snippet}
        {#snippet below()}{#if mode === 'claude'}<WizardChanges {changes} />{/if}{/snippet}
      </Triage>
    {/key}
    {/if}
  {:else if step === 'save'}
    <div class="stack">
      <h3>Save {kept.length} cards</h3>
      {#if unsaved}<p class="err" role="alert">{unsaved}</p>{/if}
      <PackNameField name={packName} />
      {#if share.shows}<ShareLine choice={share} forNew={mine.length > 0} what={packPayload('dial', listedPack('dial', kept))} />{/if}
      <Button size="lg" onclick={saveNew}>New pack</Button>
      {#if mine.length}
        <p class="faint or">or add them to one of yours</p>
        {#each mine as p (p.id)}
          <Button variant="secondary" onclick={() => addTo(p)}>+ {p.name} ({p.cards.length})</Button>
        {/each}
      {/if}
      <Button variant="ghost" onclick={() => { unsaved = ''; step = 'review'; }}>Back</Button>
    </div>
  {:else if step === 'saved' && savedPack}
    <div class="saved pop-in">
      <p class="tick" aria-hidden="true">✓</p>
      <h2>{savedPack.name}</h2>
      <p class="muted">{savedPack.cards.length} cards, saved on this phone and selected for your next game.</p>
    </div>
  {/if}
</Screen>

<style>
  .note { font-size: 0.92rem; }
  .chips { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .chip {
    min-height: 44px; padding: 0 var(--s-4); border-radius: var(--r-pill);
    background: var(--surface); border: 1.5px solid var(--line-strong); font-weight: 600;
  }
  .chip:active { background: var(--surface-hi); }
  .err { color: var(--c-bad); font-weight: 600; }
  .pair { font-weight: 600; }
  .sep { color: var(--accent); padding: 0 2px; }
  .or { text-align: center; }
  .saved { display: flex; flex-direction: column; align-items: center; text-align: center; gap: var(--s-3); padding-top: var(--s-6); }
  .tick {
    width: 84px; height: 84px; border-radius: 50%; display: grid; place-items: center;
    background: var(--c-good); color: var(--bg); font-size: 2.6rem; font-weight: 800;
  }
</style>
