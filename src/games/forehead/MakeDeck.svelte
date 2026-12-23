<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import ImportPackButton from '../../components/ImportPackButton.svelte';
  import CapCount from '../../components/CapCount.svelte';
  import { amountFor, capRule, changeFloor, type Cap, makeLabel } from '../../lib/cap';
  import Triage from '../../components/Triage.svelte';
  import PasteList from '../../components/PasteList.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import SaveTo from '../../components/SaveTo.svelte';
  import WizardEffort from '../../components/WizardEffort.svelte';
  import PreRunPrivate from '../../components/PreRunPrivate.svelte';
  import { customDecks, wordDecks } from '../../lib/packs/forehead';
  import { dedupe, slugify } from '../../lib/packTypes';
  import type { WordDeck } from '../../lib/packTypes';
  import { ShareChoice } from '../../lib/shareChoice.svelte';
  import { hasKey, WANTS } from '../../lib/claude';
  import MagicWords from '../../components/MagicWords.svelte';
  import WizardRequest from '../../components/WizardRequest.svelte';
  import PackNameField from '../../components/PackNameField.svelte';
  import WizardChanges from '../../components/WizardChanges.svelte';
  import RemakeSource from '../../components/RemakeSource.svelte';
  import { WizardChanges as Changes } from '../../lib/wizardChanges.svelte';
  import { defaultCoverFor } from '../../lib/coverArt';
  import { DEFAULT_ICON, nextIcon } from '../../lib/icon';
  import { PackName } from '../../lib/packName.svelte';
  import { droppedNote, instantBlurb, instantWords, isInstant, remakeAsk, remakeMade, remakeChange, remakeName, remakeOpen, sourceBlock } from '../../lib/remake';
  import { back, go, route } from '../../lib/router.svelte';
  import { freshName, NO_ROOM } from '../../lib/packfile';
  import { sfx } from '../../lib/sound';
  import { prefs, savePrefs } from './state.svelte';
  import { CHANGE, FIX, generateWords, MAKE_RANGE, THEME_CHIPS } from './generate';
  import { CardFix } from '../../lib/cardFix.svelte';
  import { itemKey, parsePastedWords } from './words';

  // "Make a deck": paste a list, type one by hand in the deck editor, or tell Fizzwick what you
  // want and watch words stream in → name the pack, drop the duds → save as a new deck or add to
  // one of mine. "More" asks Fizzwick for more, never repeating what is there.
  let { into = null, pasting = false, demo = null }: { into?: string | null; /** Opens on its paste tab. */ pasting?: boolean; demo?: string | null } = $props();

  const start = untrack(() => ({ into, demo: demo === 'triage', isDemo: demo != null }));
  // Decks words can be added to: my own, plus the built-in deck this was opened from (that saves an edit of it).
  const mine = [...customDecks.all(), ...wordDecks().filter((d) => d.id === start.into && customDecks.isBuiltin(d.id))];
  let target = $state(mine.some((d) => d.id === start.into) ? start.into! : 'new');
  /** What the player asked Fizzwick for, kept whole while the review is on screen. */
  let theme = $state('');
  /** A new wizard pack's name, on the review screen. */
  const packName = new PackName('Wizard pack');
  /** The review's name field, for "Rename" by Save. */
  let nameField = $state<ReturnType<typeof PackNameField>>();
  // The review demo is a wizard review: the name field starts with a name.
  if (start.demo) packName.begin('wizard', '', 'Wizard pack');
  let count = $state<Cap>(null);
  /** What Fizzwick is told for the cap. */
  const amount = $derived(amountFor(count, MAKE_RANGE));
  let phase = $state<'form' | 'triage'>(start.demo ? 'triage' : 'form');
  let items = $state<string[]>(start.demo ? ['Moon Landing', 'Taylor Swift', 'Pizza Rat', 'Spider-Man', 'Eiffel Tower', 'Karaoke Night', 'Hot Dog Eating Contest', 'Netflix and Chill', 'Zebra Crossing'] : []);
  let streaming = $state(start.demo);
  let error = $state('');
  /** The last save found no room: the review stays, saying so. */
  let unsaved = $state('');
  let controller: AbortController | null = null;
  /** The pack this one remakes ("Remake" on another game's pack), until the player detaches it. */
  const opened = remakeOpen(route.params, 'forehead', !start.into && !start.isDemo);
  let source = $state(opened.source);
  /** The address named a pack that cannot be found: one quiet line says so, until dismissed. */
  let gone = $state(opened.gone);
  const block = $derived(source ? sourceBlock(source, 'forehead') : '');
  /** What is sent as the request: the player's words, or with a source and none typed, a plain ask for a version of it. */
  const ask = $derived(remakeAsk(theme, source, 'forehead'));
  /** The review holds a Don't Say It or Sketchy pack's own words, made with no wizard. */
  let instant = $state(false);

  const targetDeck = $derived(mine.find((d) => d.id === target));
  const keyReady = $derived(hasKey());
  type Mode = 'paste' | 'hand' | 'claude';
  // Typing by hand makes a new pack; adding to one is its own editor's job.
  const MODES: { value: Mode; label: string; tip: string }[] = [
    { value: 'paste', label: 'Paste list', tip: 'Type or paste a whole list of words' },
    ...(start.into ? [] : [{ value: 'hand' as const, label: 'By hand', tip: 'Type the words in one at a time' }]),
    { value: 'claude', label: '🧙 Wizard', tip: 'Fizzwick writes words from what you ask for' },
  ];
  // svelte-ignore state_referenced_locally
  let mode = $state<Mode>(!pasting && (keyReady || start.isDemo) ? 'claude' : 'paste');
  let pasteText = $state('');
  let note = $state('');
  let deckName = $state('');

  /** Keys of the words dropped on review. */
  let dropped = $state(new Set<string>());
  /** Whether requests on this review carry a private pack's text. */
  const isPrivate = () => share.isPrivate || targetDeck?.private === true || source?.pack.private === true;
  /** "Ask for changes" on Fizzwick's words. */
  const changes = new Changes({
    game: remakeChange(CHANGE, () => block), request: () => ask, asked: () => changeFloor(count, items.length), amount: () => amount, avoid: () => targetDeck?.words ?? [],
    items: () => items, setItems: (v) => (items = v), dropped: () => dropped, setDropped: (v) => (dropped = v),
    name: () => (targetDeck ? null : packName), onItem: () => sfx.tick(), running: (): boolean => streaming || fix.busy, onStart: (n) => { share.runStarts(n); error = ''; }, isPrivate,
  });

  /** "Fix" on Fizzwick's words: words only need to be new within the pack (the one added to, when adding). */
  const fix = new CardFix({
    game: FIX, context: () => ({ request: ask, name: targetDeck?.name ?? packName.value, blurb: targetDeck?.blurb ?? '', about: targetDeck?.about, source: block, isPrivate: isPrivate() }), others: () => targetDeck?.words ?? [],
    items: () => items, setItems: (v) => (items = v), dropped: () => dropped, setDropped: (v) => (dropped = v), running: (): boolean => changes.writing,
  });

  function pasted(list: string[], skipped: string) {
    changes.clear();
    items = list;
    note = skipped;
    error = '';
    phase = 'triage';
  }

  /**
   * What saving shares to Community, and whether everything the wizard put on screen came through a
   * magic-words pass (shared only then: pasted words never were).
   */
  const share = new ShareChoice('forehead', { target: () => targetDeck ?? null, wizard: () => mode === 'claude' && !instant });
  /** Pre-run Private switch: keeps even prompt #1 private and seeds ShareLine when Triage opens. */
  let prePrivate = $state(false);
  $effect(() => {
    if (phase === 'triage' && mode === 'claude' && !targetDeck) {
      const on = untrack(() => prePrivate || source?.pack.private === true);
      if (on) untrack(() => (share.isPrivate = true));
    }
  });
  /** `top`: "Top up", exactly that many under the same cap. */
  async function run(top?: number) {
    if (changes.writing) return; // one writer at a time: a change or this run
    const freshRun = items.length === 0;
    const keepPrivate = freshRun && !targetDeck && (phase === 'triage' ? share.isPrivate : prePrivate || source?.pack.private === true);
    changes.newRun();
    share.runStarts(items.length);
    if (keepPrivate) share.isPrivate = true;
    error = '';
    streaming = true;
    phase = 'triage';
    controller?.abort();
    const ctl = (controller = new AbortController());
    const before = items.length;
    // A new pack gets a name; words added to one of mine need none.
    if (!targetDeck) packName.begin('wizard', ask, 'Wizard pack');
    if (!targetDeck && source) packName.seed(remakeName(source, 'forehead'));
    const onName = !targetDeck && packName.wanted ? (s: string) => packName.suggest(s) : undefined;
    try {
      await generateWords({
        theme: ask, amount: top ? amountFor(top, MAKE_RANGE) : amount, signal: ctl.signal, source: block, onCut: changes.runCut, isPrivate: isPrivate(),
        avoid: [...(targetDeck?.words ?? []), ...items],
        onItem: (w) => items.push(w),
        onName,
        onIcon: !targetDeck && freshRun && !chosenIcon ? (glyph) => {
          if (!ctl.signal.aborted && !chosenIcon) chosenIcon = glyph;
        } : undefined,
      });
      if (!ctl.signal.aborted && items.length === before) error = 'Fizzwick came back empty-handed. Try again, or reword what you asked for.';
    } catch (e) {
      error = (e as Error).message;
    } finally {
      if (controller === ctl) streaming = false;
    }
  }

  // A typed icon wins even if the response is still streaming. More and retries keep it.
  let chosenIcon = $state('');
  const newIcon = $derived(mode === 'paste' ? '📝' : chosenIcon || defaultCoverFor(packName.saved() + ' ' + ask).emojis[0]);

  function iconTyped(input: HTMLInputElement) {
    chosenIcon = nextIcon(newIcon, input.value) || DEFAULT_ICON;
    input.value = chosenIcon;
  }

  function save(kept: string[]) {
    let id = target;
    let saved: WordDeck;
    if (targetDeck) {
      // On top, like words typed in the deck editor: the list reads newest first.
      saved = { ...targetDeck, words: dedupe([...kept, ...targetDeck.words]) };
    } else {
      const fromPaste = mode === 'paste';
      const typed = fromPaste ? deckName.trim().slice(0, 40) || 'My pack' : packName.saved();
      const name = freshName(typed, (n) => wordDecks().some((d) => d.name.toLowerCase() === n)); // never two tiles alike
      id = 'my-' + slugify(name) + '-' + Date.now().toString(36);
      const described = instant && source ? { blurb: instantBlurb(source) } : fromPaste ? { blurb: 'Pasted list' } : remakeMade('forehead', theme, source);
      saved = share.stamp<WordDeck>({ id, name, emoji: newIcon, ...described, words: dedupe(kept) });
    }
    // A save that found no room saves and shares nothing: the review stays with its words.
    if (!customDecks.put(saved)) { unsaved = NO_ROOM; return; }
    unsaved = '';
    // A new pack the wizard made goes to the Community library; one added to is never sent from
    // here (its editor offers "Share changes").
    if (kept.length) {
      if (targetDeck) share.added(saved.id);
      else void share.saved(saved.id);
    }
    // A new pack is played on its own; words added to a pack keep the packs already picked.
    if (kept.length && !targetDeck) prefs.deckIds = [id];
    else if (kept.length && !prefs.deckIds.includes(id)) prefs.deckIds = [id, ...prefs.deckIds];
    savePrefs();
    sfx.win();
    back(into ? '/forehead/deck?id=' + encodeURIComponent(into) : '/forehead');
  }

  function imported(ids: string[]) {
    prefs.deckIds = ids;
    savePrefs();
    back('/forehead');
  }

  function cancel() {
    if (changes.busy) return changes.stop();
    if (streaming) {
      controller?.abort();
      streaming = false;
      return;
    }
    items = [];
    error = '';
    unsaved = '';
    note = '';
    phase = 'form';
    // An instant pack set aside: the source stays attached, for Fizzwick to make one instead.
    if (instant) { instant = false; mode = 'claude'; }
    chosenIcon = '';
    packName.reset();
    changes.clear();
  }

  function chip(t: string) {
    theme = t;
    sfx.tick();
  }

  onDestroy(() => controller?.abort());

  // A Don't Say It or Sketchy pack's words need no wizard: straight to the review, under its name.
  const from = opened.source;
  if (from && isInstant(from.game, 'forehead')) {
    const got = instantWords(from);
    mode = 'paste';
    deckName = remakeName(from, 'forehead');
    instant = true;
    pasted(got.words, droppedNote(got.dropped, 'forehead'));
  } else if (from) mode = 'claude';
</script>

{#snippet saveTo()}
  {#if mine.length}
    <SaveTo bind:value={target} packs={mine} key="forehead:saveto" />
  {/if}
{/snippet}

<Screen title="Make a pack" accent="var(--c-forehead)">
  {#if phase === 'form'}
    {#if !source}
      <Segmented label="How to make it" options={MODES} bind:value={mode} />
      {#if !into}<ImportPackButton game="forehead" onimported={imported} />{/if}
    {/if}
    <RemakeSource {source} bind:gone ondetach={() => (source = null)} />
    {#if mode === 'paste'}
      <p class="faint">Saving a pasted list adds words on this device. Sharing to Community is separate.</p>
      <PasteList submit="Review words" label="One word or phrase per line" placeholder={'Moon Landing\nTaylor Swift\nPizza Rat, Karaoke Night'}
        parse={(t) => parsePastedWords(t, targetDeck?.words ?? [])} onadd={pasted} bind:text={pasteText}>
        {@render saveTo()}
      </PasteList>
    {:else if mode === 'hand'}
      <div class="stack">
        <p class="faint">Name the pack, pick its icon, then type the words in one at a time.</p>
        <Button size="lg" onclick={() => go('/forehead/deck?id=new', true)} tip="Opens a new pack where you type each word">By hand</Button>
      </div>
    {:else if !keyReady && demo == null}
      <MagicWords intro={WANTS} />
    {:else}
      <form class="stack" onsubmit={(e) => { e.preventDefault(); if (ask.trim()) void run(); }}>
        <WizardRequest id="forehead-request" bind:value={theme} placeholder={source ? 'Anything else? e.g. only the hardest ones' : "e.g. French pastries you'd find in a Paris bakery, nothing too obscure"} autofocus={!source} />
        {#if !source}<div class="chips" aria-label="Ideas">
          {#each THEME_CHIPS as t (t)}
            <button type="button" class="chip" class:on={theme === t} onclick={() => chip(t)}>{t}</button>
          {/each}
        </div>{/if}
        <CapCount bind:value={count} range={MAKE_RANGE} noun="words" />
        {@render saveTo()}
        {#if !targetDeck}<PackNameField name={packName} ahead />{/if}
        <WizardEffort />
        {#if !targetDeck}<PreRunPrivate checked={prePrivate || source?.pack.private === true} locked={source?.pack.private === true} onchange={(on) => { prePrivate = on; share.isPrivate = on; }} />{/if}
        <Button type="submit" size="lg" disabled={!ask.trim()} tip="Fizzwick writes them; you choose which to keep">{makeLabel(count, 'words')}</Button>
      </form>
    {/if}
  {:else}
    <div class="head">
      {#if mode === 'paste'}
        {#if targetDeck}
          <h3>Your list</h3>
          <p class="faint">Adding to {targetDeck.name}</p>
        {:else}
          <label class="field">
            <span class="lbl">Pack name</span>
            <span class="row">
              <span class="icon" title="The pack's icon: change it in the pack's editor">{newIcon}</span>
              <input type="text" placeholder="My pack" bind:value={deckName} maxlength="40" autocomplete="off" />
            </span>
          </label>
        {/if}
      {:else}
        {#if targetDeck}
          <h3>New words</h3>
          <p class="faint">Adding to {targetDeck.name}</p>
        {:else}
          <PackNameField name={packName} bind:this={nameField}>
            {#snippet icon()}
              <input class="pack-icon" type="text" value={newIcon} aria-label="Pack icon" title="Type or paste an emoji or letter"
                onfocus={(e) => e.currentTarget.select()} oninput={(e) => iconTyped(e.currentTarget)}
                autocomplete="off" spellcheck="false" enterkeyhint="done" />
            {/snippet}
          </PackNameField>
        {/if}
      {/if}
    </div>
    {#if note}<p class="faint note">{note}</p>{/if}
    {#if unsaved}<div class="error" role="alert"><p>{unsaved}</p></div>{/if}
    {#if error}
      <div class="error" role="alert">
        <p>{error}</p>
        <Button size="sm" variant="secondary" onclick={() => run()} disabled={changes.writing}>Try again</Button>
      </div>
    {/if}
    <Triage {items} keyOf={itemKey} bind:dropped cut={changes.cut} fix={mode === 'claude' && ask && keyReady ? fix : null} cap={mode === 'claude' ? capRule(count) : null} streaming={changes.writing} stopPutsBack={changes.busy} wizard={mode === 'claude'} {share} saveName={mode === 'claude' && !targetDeck ? packName.saved() : undefined} onrename={() => nameField?.focus()} onsave={save} oncancel={cancel} onmore={mode === 'claude' && ask ? run : undefined}>
      {#snippet item(s: string)}<span class="word">{s}</span>{/snippet}
      {#snippet below()}{#if mode === 'claude' && ask}<WizardChanges {changes} />{/if}{/snippet}
    </Triage>
  {/if}
</Screen>

<style>
  .field { display: flex; flex-direction: column; gap: var(--s-1); }
  .lbl { font-weight: 600; color: var(--text-dim); font-size: 0.92rem; }
  .row { display: flex; align-items: center; gap: var(--s-2); }
  .row input { flex: 1; min-width: 0; }
  .icon { flex: none; font-size: 1.4rem; line-height: 1; }
  input.pack-icon { flex: none; width: 3.4rem; min-height: var(--tap-min); padding: 0; text-align: center; font-size: 1.4rem; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip {
    min-height: 44px; padding: 0 var(--s-4); border-radius: var(--r-pill); border: 1.5px solid var(--line-strong);
    background: transparent; color: var(--text-dim); font-weight: 600; font-size: 0.95rem;
    transition: background var(--dur) ease, color var(--dur) ease, border-color var(--dur) ease;
  }
  .chip.on { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
  .head { display: flex; flex-direction: column; gap: 2px; }
  .head h3 { font-size: 1.5rem; }
  .word { font-family: var(--font-display); font-weight: 700; font-size: 1.05rem; }
  .error {
    display: flex; align-items: center; gap: var(--s-3); justify-content: space-between; padding: var(--s-3) var(--s-4);
    border-radius: var(--r-md); background: color-mix(in srgb, var(--c-bad) 16%, var(--surface)); color: var(--on-danger);
  }
  .note { font-size: 0.92rem; }
</style>
