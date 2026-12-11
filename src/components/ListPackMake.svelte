<script lang="ts" generics="Pack extends ListPack & PackMeta">
  import { onDestroy, untrack } from 'svelte';
  import type { PackGameId } from '../app.config';
  import Screen from './Screen.svelte';
  import Button from './Button.svelte';
  import ImportPackButton from './ImportPackButton.svelte';
  import CapCount from './CapCount.svelte';
  import Triage from './Triage.svelte';
  import PasteList from './PasteList.svelte';
  import Segmented from './Segmented.svelte';
  import WizardEffort from './WizardEffort.svelte';
  import PreRunPrivate from './PreRunPrivate.svelte';
  import MagicWords from './MagicWords.svelte';
  import WizardRequest from './WizardRequest.svelte';
  import PackNameField from './PackNameField.svelte';
  import WizardChanges from './WizardChanges.svelte';
  import RemakeSource from './RemakeSource.svelte';
  import { WizardChanges as Changes } from '../lib/wizardChanges.svelte';
  import { PackName } from '../lib/packName.svelte';
  import { remakeAsk, remakeMade, remakeChange, remakeName, remakeOpen, sourceBlock } from '../lib/remake';
  import { route as here } from '../lib/router.svelte';
  import { slugify, type PackMeta } from '../lib/packTypes';
  import { hasKey, WANTS } from '../lib/claude';
  import { sfx } from '../lib/sound';
  import { ShareChoice } from '../lib/shareChoice.svelte';
  import { libraryNote } from '../lib/library';
  import { NO_ROOM, putSplit, splitNote, type AnyPack } from '../lib/packfile';
  import { addItems, itemKey, packItems, parseLists, type ListItem, type ListPack, type ListSpec } from '../lib/listPack';
  import { askLine, changeGame, generateItems, listCapRule, type ListWizard } from '../lib/listWizard';
  import { amountFor, changeFloor, type Cap, type CapRange, makeLabel } from '../lib/cap';
  import { CardFix } from '../lib/cardFix.svelte';
  import type { FixGame } from '../lib/fixCards';

  // "Make a pack" for a list pack (Doodle Brawl, Bad Hand, Sketchy, Would You Rather, Smarty Pants):
  // paste a list, one item per line (numbers, bullets and quotes dropped), or tell Fizzwick what you
  // want and watch his items stream in; name the pack, drop the duds, save as a new pack.
  let {
    game,
    specs,
    packs,
    wizard,
    fix: fixGame,
    range,
    chips,
    route,
    pasteLabel = '',
    pastePlaceholder = '',
    pasteExamples,
    defaultName,
    requestHint,
    onsaved,
    onback,
  }: {
    game: PackGameId;
    specs: readonly ListSpec[];
    packs: () => Pack[];
    wizard: ListWizard;
    /** How Fizzwick fixes chosen cards of this game (its generate.ts `FIX`). */
    fix: FixGame<ListItem>;
    range: CapRange;
    chips: readonly string[];
    /** Which list a pasted line goes in; none: the paste box has a switch for it (Sketchy). */
    route?: (line: string) => string;
    pasteLabel?: string;
    /** A few example lines (with `route`). */
    pastePlaceholder?: string;
    /** Without `route`: example lines for each list, by field. */
    pasteExamples?: Record<string, string>;
    defaultName: string;
    /** A descriptive example request for this game, starting "e.g.". */
    requestHint: string;
    /** The packs saved: one, or several when it was too long for one. */
    onsaved: (ids: string[]) => void;
    onback: () => void;
  } = $props();

  const MODES = [{ value: 'paste' as const, label: 'Paste', tip: 'Type or paste your own, one per line' }, { value: 'claude' as const, label: '🧙 Wizard', tip: 'Fizzwick writes a pack from what you ask for' }];
  let mode = $state<'paste' | 'claude'>(hasKey() ? 'claude' : 'paste');
  /** A pasted list's name, typed on the paste screen. */
  let name = $state('');
  /** The wizard pack's name, on the review screen; empty, it shows and saves as `defaultName`. */
  // svelte-ignore state_referenced_locally
  const packName = new PackName(defaultName);
  /** The review's name field, for "Rename" by Save. */
  let nameField = $state<ReturnType<typeof PackNameField>>();
  /** What the player asked Fizzwick for, kept whole while the review is on screen. */
  let theme = $state('');
  let count = $state<Cap>(null);
  // svelte-ignore state_referenced_locally
  let pasteField = $state(specs[0].field);
  let items = $state<ListItem[]>([]);
  let reviewing = $state(false);
  let streaming = $state(false);
  let error = $state('');
  /** Why the pack could not be saved; everything on screen stays, to try again. */
  let unsaved = $state('');
  let ctrl: AbortController | null = null;
  onDestroy(() => ctrl?.abort());
  /** The pack this one remakes ("Remake" on another game's pack), until the player detaches it. */
  // svelte-ignore state_referenced_locally
  const opened = remakeOpen(here.params, game);
  let source = $state(opened.source);
  /** The address named a pack that cannot be found: one quiet line says so, until dismissed. */
  let gone = $state(opened.gone);
  const block = $derived(source ? sourceBlock(source, game) : '');
  /** What is sent as the request: the player's words, or with a source and none typed, a plain ask for a version of it. */
  const ask = $derived(remakeAsk(theme, source, game));
  const keyOf = $derived(itemKey(specs));
  /** What Fizzwick is told for the cap. */
  const amount = $derived(amountFor(count, range));
  const lists = $derived(count === null ? '' : askLine(wizard, wizard.split(count)));
  const pasteSpec = $derived(specs.find((x) => x.field === pasteField) ?? specs[0]);
  const one = $derived(specs.length > 1 ? 'items' : specs[0].many);

  /** Keys of the items dropped on review. */
  let dropped = $state(new Set<string>());
  /** Whether requests on this review carry a private pack's text. */
  const isPrivate = () => share.isPrivate || source?.pack.private === true;
  /** "Ask for changes" on Fizzwick's items. */
  // svelte-ignore state_referenced_locally
  const changes = new Changes({
    game: remakeChange(changeGame(wizard, range.max), () => block), request: () => ask, asked: () => changeFloor(count, items.filter((i) => i.field === specs[0].field).length), amount: () => amount, avoid: () => packs().flatMap((p) => packItems(specs, p)),
    items: () => items, setItems: (v) => (items = v), dropped: () => dropped, setDropped: (v) => (dropped = v),
    name: () => packName, onItem: () => sfx.tick(), running: (): boolean => streaming || fix.busy, onStart: (n) => { share.runStarts(n); error = ''; }, isPrivate,
  });

  /** "Fix" on Fizzwick's items: every other pack's items are in use (a list game's items are new across all packs). */
  // svelte-ignore state_referenced_locally
  const fix = new CardFix({
    game: fixGame, context: () => ({ request: ask, name: packName.value, blurb: '', source: block, isPrivate: isPrivate() }), others: () => packs().flatMap((p) => packItems(specs, p)),
    items: () => items, setItems: (v) => (items = v), dropped: () => dropped, setDropped: (v) => (dropped = v), running: (): boolean => changes.writing,
  });

  function newId(n: string): string {
    const taken = new Set(packs().map((p) => p.id));
    let id = slugify(n);
    for (let k = 2; taken.has(id); k++) id = `${slugify(n)}-${k}`;
    return id;
  }

  const empty = (id: string, n: string, blurb: string): Pack =>
    ({ id, name: n, blurb, ...Object.fromEntries(specs.map((s) => [s.field, []])) }) as unknown as Pack;

  /** Once a save split the pack: where the parts are (none shared by this save), on whatever page comes next. */
  const tellRest = (saved: Pack[], held: boolean) => {
    if (saved.length > 1) libraryNote(splitNote(saved.map((p) => p.name), held));
  };

  function add(list: ListItem[]) {
    const n = name.trim() || defaultName;
    const id = newId(n);
    const saved = putSplit(game, addItems(empty(id, n, 'Pasted list'), specs, list));
    if (!saved.length) { unsaved = NO_ROOM; return; }
    tellRest(saved, false);
    onsaved(saved.map((p) => p.id));
  }

  /**
   * What saving shares to Community, and whether everything the wizard put on screen came through a
   * magic-words pass (shared only then, and only in a game the Community library takes).
   */
  // svelte-ignore state_referenced_locally
  const share = new ShareChoice(game);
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
    packName.begin('wizard', ask, defaultName);
    if (source) packName.seed(remakeName(source, game));
    reviewing = true;
    error = '';
    streaming = true;
    const c = (ctrl = new AbortController());
    try {
      const avoid = [...items, ...packs().flatMap((p) => packItems(specs, p))];
      const onName = packName.wanted ? (s: string) => packName.suggest(s) : undefined;
      const a = top ? amountFor(top, range) : amount;
      const n = await generateItems(wizard, { theme: ask, amount: a, avoid, onItem: (i) => { items.push(i); sfx.tick(); }, onName, signal: c.signal, source: block, onCut: changes.runCut, isPrivate: isPrivate() });
      if (!c.signal.aborted && n === 0) error = `No usable ${one} came back. Try again or ask for something else.`;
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
    packName.reset();
    changes.clear();
  }

  function save(kept: ListItem[]) {
    const n = packName.saved();
    const id = newId(n);
    const pack = share.stamp(addItems({ ...empty(id, n, ''), ...remakeMade(game, theme, source) }, specs, $state.snapshot(kept) as ListItem[]));
    // Too long for one: it would have been published, so the note says none of it was.
    const held = share.shows && !share.isPrivate;
    const saved = putSplit(game, pack);
    if (!saved.length) { unsaved = NO_ROOM; return; }
    tellRest(saved, held);
    void share.saved(saved.map((p) => p.id));
    sfx.correct();
    onsaved(saved.map((p) => p.id));
  }
</script>

<Screen title="Make a pack" onback={() => { ctrl?.abort(); onback(); }}>
  {#if !reviewing && !source}
    <Segmented label="How to make it" options={MODES} bind:value={mode} />
    <ImportPackButton {game} onimported={onsaved} />
  {/if}
  {#if !reviewing}<RemakeSource {source} bind:gone ondetach={() => (source = null)} />{/if}
  {#if !reviewing && mode === 'paste' && !source}
    <label class="field">
      <span>Pack name</span>
      <input type="text" bind:value={name} maxlength="40" placeholder="Our friend group" autocomplete="off" />
    </label>
    {#if !route}
      <Segmented label="What you are pasting" bind:value={pasteField} options={specs.map((s) => ({ value: s.field, label: s.many.charAt(0).toUpperCase() + s.many.slice(1) }))} />
      {#if pasteSpec.hint}<p class="faint small">{pasteSpec.hint}</p>{/if}
    {/if}
    {#if unsaved}<div class="error" role="alert"><p>{unsaved}</p></div>{/if}
    <PasteList submit="Save these" label={route ? pasteLabel : `One ${pasteSpec.one} per line`} placeholder={route ? pastePlaceholder : (pasteExamples?.[pasteSpec.field] ?? pasteSpec.example)}
      parse={(text) => parseLists(text, specs, route ?? (() => pasteField))} onadd={(list) => add(list)} />
  {:else if !reviewing && !hasKey()}
    <MagicWords intro={WANTS} />
  {:else if !reviewing}
    <form class="stack" onsubmit={(e) => { e.preventDefault(); void run(); }}>
      <WizardRequest id="{game}-request" bind:value={theme} placeholder={source ? 'Anything else? e.g. only the hardest ones' : requestHint} />
      {#if !source}<div class="chips" role="group" aria-label="Ideas">
        {#each chips as t (t)}
          <button type="button" class="chip" class:on={theme === t} onclick={() => (theme = t)}>{t}</button>
        {/each}
      </div>{/if}
      <PackNameField name={packName} ahead />
      <CapCount bind:value={count} {range} noun={specs[0].many} />
      <WizardEffort />
      <PreRunPrivate checked={prePrivate || source?.pack.private === true} locked={source?.pack.private === true} onchange={(on) => { prePrivate = on; share.isPrivate = on; }} />
      <p class="faint small">Fizzwick writes as many good ones as he can{lists ? `, up to ${lists}` : ''}. You keep the best.</p>
      <Button type="submit" size="lg" disabled={!ask.trim()} tip="Fizzwick writes it; you choose what to keep">{makeLabel(count, specs[0].many)}</Button>
    </form>
  {:else}
    <PackNameField name={packName} bind:this={nameField} />
    {#if error}
      <div class="error" role="alert">
        <p>{error}</p>
        {#if !hasKey()}<MagicWords intro={WANTS} />{:else if !changes.writing}<Button variant="secondary" size="sm" onclick={() => run()}>Try again</Button>{/if}
      </div>
    {/if}
    {#if items.length === 0 && streaming}
      <p class="waiting"><span class="dot" aria-hidden="true"></span> Fizzwick is conjuring your {one}…</p>
    {/if}
    {#if unsaved}<div class="error" role="alert"><p>{unsaved}</p></div>{/if}
    <Triage {items} {keyOf} bind:dropped cut={changes.cut} fix={hasKey() ? fix : null} cap={listCapRule(wizard, count)} streaming={changes.writing} stopPutsBack={changes.busy} wizard {share} saveName={packName.saved()} onrename={() => nameField?.focus()} draft={(k) => addItems(empty('', '', ''), specs, k) as unknown as AnyPack} onsave={save} oncancel={cancel} onmore={hasKey() ? run : undefined}>
      {#snippet below()}<WizardChanges {changes} />{/snippet}
      {#snippet item(i: ListItem)}
        <span class="it">
          {#if specs.length > 1}<span class="tag">{specs.find((s) => s.field === i.field)?.one}</span>{/if}
          <span class="q">{i.text}</span>
        </span>
      {/snippet}
    </Triage>
  {/if}
</Screen>

<style>
  .small { font-size: 0.9rem; margin: 0; }
  .field { display: flex; flex-direction: column; gap: var(--s-1); font-weight: 600; color: var(--text-dim); }
  .chips { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .chip { min-height: 44px; padding: 0 var(--s-4); border-radius: var(--r-pill); border: 1.5px solid var(--line-strong); background: var(--surface); font-weight: 600; }
  .chip.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 22%, var(--surface)); }
  .error { display: flex; flex-direction: column; gap: var(--s-2); align-items: flex-start; padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: color-mix(in srgb, var(--c-bad) 16%, var(--surface)); }
  .waiting { display: flex; align-items: center; gap: var(--s-2); color: var(--text-dim); }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); animation: pulse 1s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.3; transform: scale(0.7); } }
  .it { display: flex; flex-direction: column; gap: 2px; text-align: left; }
  .q { font-weight: 700; }
  .tag { align-self: flex-start; font-size: max(min(var(--text-floor), calc(0.7rem / var(--text-scale))), 0.7rem); text-transform: uppercase; letter-spacing: 0.06em; padding: 1px 6px; border-radius: var(--r-pill); background: var(--surface-hi); color: var(--text-dim); }
</style>
