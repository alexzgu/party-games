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
  import { NO_ROOM } from '../../lib/packfile';
  import { customQuick, quickPacks } from '../../lib/packs/quick';
  import { slugify } from '../../lib/packTypes';
  import type { QuickPack } from '../../lib/packTypes';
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
  import { sfx } from '../../lib/sound';
  import { CHANGE, FIX, generatePrompts, MAKE_RANGE, THEME_CHIPS } from './generate';
  import { CardFix } from '../../lib/cardFix.svelte';
  import { parsePasted } from './parse';
  import { promptKey } from './logic';
  import { ShareChoice } from '../../lib/shareChoice.svelte';

  // "Make a pack": paste a list, or tell Fizzwick what you want and watch his prompts stream in;
  // name the pack, drop the duds, save as a pack.
  let { onsaved, onback, demoItems = null }: {
    onsaved: (packId: string) => void;
    onback: () => void;
    demoItems?: string[] | null;
  } = $props();

  const myPacks: QuickPack[] = customQuick.all();
  const keyed = $derived(hasKey() || !!demoItems);

  // svelte-ignore state_referenced_locally
  let items = $state<string[]>(demoItems ?? []);
  // svelte-ignore state_referenced_locally
  let reviewing = $state(!!demoItems);
  /** What the player asked Fizzwick for, kept whole while the review is on screen. */
  // svelte-ignore state_referenced_locally
  let theme = $state(demoItems ? 'Food & drink' : '');
  /** The pack this one remakes ("Remake" on another game's pack), until the player detaches it. */
  // svelte-ignore state_referenced_locally
  const opened = remakeOpen(route.params, 'quick', !(demoItems));
  let source = $state(opened.source);
  /** The address named a pack that cannot be found: one quiet line says so, until dismissed. */
  let gone = $state(opened.gone);
  const block = $derived(source ? sourceBlock(source, 'quick') : '');
  /** What is sent as the request: the player's words, or with a source and none typed, a plain ask for a version of it. */
  const ask = $derived(remakeAsk(theme, source, 'quick'));
  /** A new pack's name: Fizzwick's on the review screen, or typed for a pasted list. */
  const packName = new PackName();
  /** The review's name field, for "Rename" by Save. */
  let nameField = $state<ReturnType<typeof PackNameField>>();
  // svelte-ignore state_referenced_locally
  if (demoItems) packName.begin('wizard', theme, 'My pack');
  let dest = $state('new');
  let count = $state<Cap>(null);
  /** What Fizzwick is told for the cap. */
  const amount = $derived(amountFor(count, MAKE_RANGE));
  let streaming = $state(false);
  let error = $state('');
  /** The last save found no room: the review stays, saying so. */
  let unsaved = $state('');
  let ctrl: AbortController | null = null;

  const destPack = $derived(myPacks.find((p) => p.id === dest));

  const MODES = [{ value: 'paste' as const, label: 'Paste', tip: 'Type or paste your own, one per line' }, { value: 'claude' as const, label: '🧙 Wizard', tip: 'Fizzwick writes prompts from what you ask for' }];
  // svelte-ignore state_referenced_locally
  let mode = $state<'paste' | 'claude'>(keyed || source ? 'claude' : 'paste');
  let pasteText = $state('');
  let note = $state('');

  /** Keys of the items dropped on review. */
  let dropped = $state(new Set<string>());
  /** Whether requests on this review carry a private pack's text. */
  const isPrivate = () => share.isPrivate || destPack?.private === true || source?.pack.private === true;
  /** "Ask for changes" on Fizzwick's list. */
  const changes = new Changes({
    game: remakeChange(CHANGE, () => block), request: () => ask, asked: () => changeFloor(count, items.length), amount: () => amount, avoid: () => allPrompts(),
    items: () => items, setItems: (v) => (items = v), dropped: () => dropped, setDropped: (v) => (dropped = v),
    name: () => (destPack ? null : packName), onItem: () => sfx.tick(), running: (): boolean => streaming || fix.busy, onStart: (n) => { share.runStarts(n); error = ''; }, isPrivate,
  });

  /** Every prompt on the phone, the pack added to included: a prompt is never in two packs. */
  const allPrompts = (): string[] => [...new Map([...(destPack?.prompts ?? []), ...quickPacks().flatMap((p) => p.prompts)].map((q) => [promptKey(q), q])).values()];

  /** "Fix" on Fizzwick's prompts: a prompt is never in two packs. */
  const fix = new CardFix({
    game: FIX, context: () => ({ request: ask, name: destPack?.name ?? packName.value, blurb: destPack?.blurb ?? '', about: destPack?.about, source: block, isPrivate: isPrivate() }), others: () => allPrompts(),
    items: () => items, setItems: (v) => (items = v), dropped: () => dropped, setDropped: (v) => (dropped = v), running: (): boolean => changes.writing,
  });

  function pasted(list: string[], skipped: string) {
    changes.clear();
    packName.begin('paste', '', ''); // a pasted list is a new pack: a name typed for another is forgotten
    items = list;
    note = skipped;
    error = '';
    reviewing = true;
  }

  /** What saving shares to Community, and whether everything the wizard put on screen came through a pass (shared only then: pasted items never were). */
  const share = new ShareChoice('quick', { target: () => destPack ?? null, wizard: () => mode === 'claude' });
  /** Pre-run Private switch: keeps even prompt #1 private and seeds ShareLine when Triage opens. */
  let prePrivate = $state(false);
  $effect(() => {
    if (reviewing && mode === 'claude' && !destPack) {
      const on = untrack(() => prePrivate || source?.pack.private === true);
      if (on) untrack(() => (share.isPrivate = true));
    }
  });
  /** `top`: "Top up", exactly that many under the same cap. */
  async function run(top?: number) {
    if (changes.writing) return; // one writer at a time: a change or this run
    const freshRun = items.length === 0;
    const keepPrivate = freshRun && !destPack && (reviewing ? share.isPrivate : prePrivate || source?.pack.private === true);
    changes.newRun();
    share.runStarts(items.length);
    if (keepPrivate) share.isPrivate = true;
    if (!ask.trim()) return;
    // A new pack gets a name; cards added to one of mine need none.
    if (!destPack) packName.begin('wizard', ask, 'My pack');
    if (!destPack && source) packName.seed(remakeName(source, 'quick'));
    const onName = !destPack && packName.wanted ? (s: string) => packName.suggest(s) : undefined;
    reviewing = true;
    error = '';
    streaming = true;
    ctrl = new AbortController();
    const signal = ctrl.signal;
    const before = items.length;
    try {
      await generatePrompts({
        theme: ask,
        amount: top ? amountFor(top, MAKE_RANGE) : amount,
        source: block,
        existing: [...$state.snapshot(items), ...allPrompts()],
        onName,
        onCut: changes.runCut,
        onPrompt: (p) => { items.push(p); sfx.tick(); },
        signal,
        isPrivate: isPrivate(),
      });
      if (!signal.aborted && items.length === before) error = 'No usable prompts came back. Try again or ask for something else.';
    } catch (e) {
      error = (e as Error).message;
    } finally {
      streaming = false;
      ctrl = null;
    }
  }

  function cancel() {
    if (changes.busy) return changes.stop();
    if (streaming) { ctrl?.abort(); return; }
    items = [];
    error = '';
    unsaved = '';
    note = '';
    reviewing = false;
    packName.reset();
    changes.clear();
  }

  function uniqueId(name: string): string {
    let base = slugify(name);
    if (customQuick.isBuiltin(base)) base = 'my-' + base;
    let id = base;
    for (let n = 2; myPacks.some((p) => p.id === id); n++) id = `${base}-${n}`;
    return id;
  }

  /**
   * Saves the pack; false when it found no room (nothing saved or shared). A new one the wizard made
   * then goes to the Community library, one added to never does from here (its editor offers "Share changes").
   */
  const keep = (pack: QuickPack, made: boolean): boolean => {
    if (!customQuick.put(pack)) return false;
    if (made) void share.saved(pack.id);
    else share.added(pack.id);
    return true;
  };

  function save(kept: string[]) {
    if (destPack) {
      const have = new Set(destPack.prompts.map(promptKey));
      const pack = { ...destPack, prompts: [...destPack.prompts, ...kept.filter((p) => !have.has(promptKey(p)))] };
      if (!keep(pack, false)) { unsaved = NO_ROOM; return; }
      onsaved(destPack.id);
    } else {
      const name = packName.saved();
      const id = uniqueId(name);
      const described = mode === 'paste' ? { blurb: 'Pasted list' } : remakeMade('quick', source ? theme : theme.trim() || name, source);
      const pack = share.stamp<QuickPack>({ id, name, ...described, prompts: [...kept] });
      if (!keep(pack, true)) { unsaved = NO_ROOM; return; }
      onsaved(id);
    }
    sfx.correct();
  }

  onDestroy(() => ctrl?.abort());
</script>

{#snippet saveTo()}
  {#if myPacks.length}
    <SaveTo bind:value={dest} packs={myPacks} key="quick:saveto" />
  {/if}
{/snippet}

<Screen title="Make a pack" onback={() => { ctrl?.abort(); onback(); }}>
  {#if !reviewing && !source}
    <Segmented label="How to make it" options={MODES} bind:value={mode} />
    <ImportPackButton game="quick" onimported={([id]) => { if (id) onsaved(id); }} />
  {/if}
  {#if !reviewing}<RemakeSource {source} bind:gone ondetach={() => (source = null)} />{/if}
  {#if !reviewing && mode === 'paste' && !source}
    <PasteList submit="Review prompts" label="One prompt per line. Each reads “Name 3 …”."
      placeholder={"things you'd find in a fridge\nwords that rhyme with night\nsongs by Taylor Swift"}
      parse={(t) => parsePasted(t, destPack?.prompts ?? [])} onadd={pasted} bind:text={pasteText}>
      {@render saveTo()}
    </PasteList>
  {:else if !reviewing && !keyed}
    <MagicWords intro={WANTS} />
  {:else if !reviewing}
    <form class="theme" onsubmit={(e) => { e.preventDefault(); void run(); }}>
      <WizardRequest id="quick-request" bind:value={theme} placeholder={source ? 'Anything else? e.g. only the hardest ones' : 'e.g. our college days: dorm life, finals, bad dining hall food'} />
      {#if !source}<div class="chips" role="group" aria-label="Ideas">
        {#each THEME_CHIPS as c (c)}
          <button type="button" class="chip" class:on={theme === c} onclick={() => (theme = c)}>{c}</button>
        {/each}
      </div>{/if}
      <CapCount bind:value={count} range={MAKE_RANGE} noun="prompts" />
      {@render saveTo()}
      {#if !destPack}<PackNameField name={packName} ahead />{/if}
      <WizardEffort />
      {#if !destPack}<PreRunPrivate checked={prePrivate || source?.pack.private === true} locked={source?.pack.private === true} onchange={(on) => { prePrivate = on; share.isPrivate = on; }} />{/if}
      <p class="faint small">Fizzwick writes as many good ones as he can{count === null ? '' : `, up to ${count} prompts`}. You keep the best.</p>
      <Button type="submit" size="lg" disabled={!ask.trim()} tip="Fizzwick writes them; you choose which to keep">{makeLabel(count, 'prompts')}</Button>
    </form>
  {:else}
    {#if !destPack}
      <PackNameField name={packName} bind:this={nameField} />
    {:else}
      <p class="muted">Adding to <b>{destPack.name}</b></p>
    {/if}
    {#if note}<p class="faint small">{note}</p>{/if}
    {#if unsaved}<div class="error" role="alert"><p>{unsaved}</p></div>{/if}

    {#if error}
      <div class="error" role="alert">
        <p>{error}</p>
        {#if !changes.writing}<Button variant="secondary" size="sm" onclick={() => run()}>Try again</Button>{/if}
      </div>
    {/if}

    {#if items.length === 0 && streaming}
      <p class="waiting"><span class="dot" aria-hidden="true"></span> Fizzwick is conjuring your prompts…</p>
    {/if}

    <Triage {items} keyOf={promptKey} bind:dropped cut={changes.cut} fix={mode === 'claude' && keyed ? fix : null} cap={mode === 'claude' ? capRule(count) : null} streaming={changes.writing} stopPutsBack={changes.busy} wizard={mode === 'claude'} {share} saveName={destPack ? undefined : packName.saved()} onrename={() => nameField?.focus()} onsave={save} oncancel={cancel} onmore={mode === 'claude' ? run : undefined}>
      {#snippet below()}{#if mode === 'claude'}<WizardChanges {changes} />{/if}{/snippet}
      {#snippet item(p)}<span class="it"><span class="lead">Name 3</span> {p}</span>{/snippet}
    </Triage>
  {/if}
</Screen>

<style>
  .small { font-size: 0.9rem; }
  .theme { display: flex; flex-direction: column; gap: var(--s-3); }
  .chips { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .chip { min-height: 44px; padding: 0 var(--s-4); border-radius: var(--r-pill); border: 1.5px solid var(--line-strong); background: var(--surface); font-weight: 600; }
  .chip.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 22%, var(--surface)); }
  .error { display: flex; flex-direction: column; gap: var(--s-2); align-items: flex-start; padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: color-mix(in srgb, var(--c-bad) 16%, var(--surface)); }
  .waiting { display: flex; align-items: center; gap: var(--s-2); color: var(--text-dim); }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); animation: pulse 1s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.3; transform: scale(0.7); } }
  .it { font-weight: 700; }
  .lead { color: var(--text-faint); font-weight: 600; }
</style>
