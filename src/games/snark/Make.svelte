<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import ImportPackButton from '../../components/ImportPackButton.svelte';
  import CapCount from '../../components/CapCount.svelte';
  import { amountFor, changeFloor, type Cap, makeLabel } from '../../lib/cap';
  import Triage from '../../components/Triage.svelte';
  import PasteList from '../../components/PasteList.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import WizardEffort from '../../components/WizardEffort.svelte';
  import PreRunPrivate from '../../components/PreRunPrivate.svelte';
  import MagicWords from '../../components/MagicWords.svelte';
  import WizardRequest from '../../components/WizardRequest.svelte';
  import PackNameField from '../../components/PackNameField.svelte';
  import WizardChanges from '../../components/WizardChanges.svelte';
  import RemakeSource from '../../components/RemakeSource.svelte';
  import { WizardChanges as Changes } from '../../lib/wizardChanges.svelte';
  import { PackName } from '../../lib/packName.svelte';
  import { remakeAsk, remakeMade, remakeChange, remakeName, remakeOpen, sourceBlock } from '../../lib/remake';
  import { route } from '../../lib/router.svelte';
  import { customSnark, snarkPacks } from '../../lib/packs/snark';
  import { slugify } from '../../lib/packTypes';
  import { NO_ROOM } from '../../lib/packfile';
  import { hasKey, WANTS } from '../../lib/claude';
  import { sfx } from '../../lib/sound';
  import { parsePrompts as parse } from './prompts';
  import { CHANGE, FIX, generateItems, MAKE_RANGE, snarkCapRule, THEME_CHIPS } from './generate';
  import { CardFix } from '../../lib/cardFix.svelte';
  import { addItems, itemKey, packTexts, type SnarkItem } from './pack';
  import { ShareChoice } from '../../lib/shareChoice.svelte';
  import WizardItem from './WizardItem.svelte';

  // "Make a pack": paste a list, one prompt per line (numbers, bullets and quotes dropped), or tell
  // Fizzwick what you want and watch his prompts stream in, each with a stock answer for "Suggest",
  // plus finals for three-line duels; name the pack, drop the duds, save as a new pack.
  let { onsaved, onback }: { onsaved: (id: string) => void; onback: () => void } = $props();

  const MODES = [{ value: 'paste' as const, label: 'Paste', tip: 'Type or paste your own, one per line' }, { value: 'claude' as const, label: '🧙 Wizard', tip: 'Fizzwick writes prompts from what you ask for' }];
  /** The pack this one remakes ("Remake" on another game's pack), until the player detaches it. */
  // svelte-ignore state_referenced_locally
  const opened = remakeOpen(route.params, 'snark');
  let source = $state(opened.source);
  /** The address named a pack that cannot be found: one quiet line says so, until dismissed. */
  let gone = $state(opened.gone);
  const block = $derived(source ? sourceBlock(source, 'snark') : '');
  // svelte-ignore state_referenced_locally
  let mode = $state<'paste' | 'claude'>(hasKey() || source ? 'claude' : 'paste');
  /** A pasted list's name, typed on the paste screen. */
  let name = $state('');
  /** The wizard pack's name, on the review screen. */
  const packName = new PackName('My prompts');
  /** The review's name field, for "Rename" by Save. */
  let nameField = $state<ReturnType<typeof PackNameField>>();
  /** What the player asked Fizzwick for, kept whole while the review is on screen. */
  let theme = $state('');
  /** What is sent as the request: the player's words, or with a source and none typed, a plain ask for a version of it. */
  const ask = $derived(remakeAsk(theme, source, 'snark'));
  let count = $state<Cap>(null);
  /** What Fizzwick is told for the cap. */
  const amount = $derived(amountFor(count, MAKE_RANGE));
  let items = $state<SnarkItem[]>([]);
  let reviewing = $state(false);
  let streaming = $state(false);
  let error = $state('');
  /** The last save found no room: the paste or the review stays, saying so. */
  let unsaved = $state('');
  let ctrl: AbortController | null = null;
  onDestroy(() => ctrl?.abort());

  /** Keys of the items dropped on review. */
  let dropped = $state(new Set<string>());
  /** Whether requests on this review carry a private pack's text. */
  const isPrivate = () => share.isPrivate || source?.pack.private === true;
  /** "Ask for changes" on Fizzwick's prompts. */
  const changes = new Changes({
    game: remakeChange(CHANGE, () => block), request: () => ask, asked: () => changeFloor(count, items.filter((i) => i.kind === 'prompt').length), amount: () => amount, avoid: () => snarkPacks().flatMap(packTexts),
    items: () => items, setItems: (v) => (items = v), dropped: () => dropped, setDropped: (v) => (dropped = v),
    name: () => packName, onItem: () => sfx.tick(), running: (): boolean => streaming || fix.busy, onStart: (n) => { share.runStarts(n); error = ''; }, isPrivate,
  });

  /** "Fix" on Fizzwick's prompts: a prompt is never in two packs. */
  const fix = new CardFix({
    game: FIX, context: () => ({ request: ask, name: packName.value, blurb: '', source: block, isPrivate: isPrivate() }), others: () => snarkPacks().flatMap(packTexts),
    items: () => items, setItems: (v) => (items = v), dropped: () => dropped, setDropped: (v) => (dropped = v), running: (): boolean => changes.writing,
  });

  function newId(n: string): string {
    const taken = new Set(snarkPacks().map((p) => p.id));
    let id = slugify(n);
    for (let k = 2; taken.has(id); k++) id = `${slugify(n)}-${k}`;
    return id;
  }

  function add(prompts: string[]) {
    const n = name.trim() || 'My prompts';
    const id = newId(n);
    if (!customSnark.put({ id, name: n, blurb: `${prompts.length} prompts`, prompts })) { unsaved = NO_ROOM; return; }
    onsaved(id);
  }

  /** Whether everything the wizard put on screen came through a magic-words pass (shared only then). */
  const share = new ShareChoice('snark');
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
    packName.begin('wizard', ask, 'My prompts');
    if (source) packName.seed(remakeName(source, 'snark'));
    const onName = packName.wanted ? (s: string) => packName.suggest(s) : undefined;
    reviewing = true;
    error = '';
    streaming = true;
    const c = (ctrl = new AbortController());
    try {
      const avoid = [...items.map((i) => i.prompt), ...snarkPacks().flatMap(packTexts)];
      const n = await generateItems({ theme: ask, source: block, amount: top ? amountFor(top, MAKE_RANGE) : amount, avoid, onItem: (i) => { items.push(i); sfx.tick(); }, onName, signal: c.signal, onCut: changes.runCut, isPrivate: isPrivate() });
      if (!c.signal.aborted && n === 0) error = 'No usable prompts came back. Try again or ask for something else.';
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
    unsaved = '';
    reviewing = false;
    packName.reset();
    changes.clear();
  }

  function save(kept: SnarkItem[]) {
    const n = packName.saved();
    const id = newId(n);
    const pack = share.stamp(addItems({ id, name: n, ...remakeMade('snark', theme, source), prompts: [] }, $state.snapshot(kept) as SnarkItem[]));
    // A save that found no room saves and shares nothing: the review stays with its prompts.
    if (!customSnark.put(pack)) { unsaved = NO_ROOM; return; }
    void share.saved(pack.id);
    sfx.correct();
    onsaved(id);
  }
</script>

<Screen title="Make a pack" onback={() => { ctrl?.abort(); onback(); }}>
  {#if !reviewing && !source}
    <Segmented label="How to make it" options={MODES} bind:value={mode} />
    <ImportPackButton game="snark" onimported={([id]) => { if (id) onsaved(id); }} />
  {/if}
  {#if !reviewing}<RemakeSource {source} bind:gone ondetach={() => (source = null)} />{/if}
  {#if !reviewing && mode === 'paste' && !source}
    <label class="field">
      <span>Pack name</span>
      <input type="text" bind:value={name} maxlength="40" placeholder="Our friend group" autocomplete="off" />
    </label>
    {#if unsaved}<div class="error" role="alert"><p>{unsaved}</p></div>{/if}
    <PasteList submit="Save these" label="One prompt per line" placeholder={'The worst thing to say at brunch\nA terrible name for a group chat\nWhat Dave is really doing on his phone'} {parse} onadd={(list) => add(list)} />
  {:else if !reviewing && !hasKey()}
    <MagicWords intro={WANTS} />
  {:else if !reviewing}
    <form class="stack" onsubmit={(e) => { e.preventDefault(); void run(); }}>
      <WizardRequest id="snark-request" bind:value={theme} placeholder={source ? 'Anything else? e.g. only the hardest ones' : 'e.g. living with roommates: chore wars, passive-aggressive notes, a bit cheeky'} />
      {#if !source}<div class="chips" role="group" aria-label="Ideas">
        {#each THEME_CHIPS as t (t)}
          <button type="button" class="chip" class:on={theme === t} onclick={() => (theme = t)}>{t}</button>
        {/each}
      </div>{/if}
      <PackNameField name={packName} ahead />
      <CapCount bind:value={count} range={MAKE_RANGE} noun="prompts" />
      <WizardEffort />
      <PreRunPrivate checked={prePrivate || source?.pack.private === true} locked={source?.pack.private === true} onchange={(on) => { prePrivate = on; share.isPrivate = on; }} />
      <p class="faint small">Each prompt comes with a stock answer for “Suggest”, plus a few finals for three-line duels. You keep the good ones.</p>
      <Button type="submit" size="lg" disabled={!ask.trim()} tip="Fizzwick writes them; you choose which to keep">{makeLabel(count, 'prompts')}</Button>
    </form>
  {:else}
    <PackNameField name={packName} bind:this={nameField} />
    {#if unsaved}<div class="error" role="alert"><p>{unsaved}</p></div>{/if}
    {#if error}
      <div class="error" role="alert">
        <p>{error}</p>
        {#if !hasKey()}<MagicWords intro={WANTS} />{:else if !changes.writing}<Button variant="secondary" size="sm" onclick={() => run()}>Try again</Button>{/if}
      </div>
    {/if}
    {#if items.length === 0 && streaming}
      <p class="waiting"><span class="dot" aria-hidden="true"></span> Fizzwick is conjuring your prompts…</p>
    {/if}
    <Triage {items} keyOf={itemKey} bind:dropped cut={changes.cut} fix={hasKey() ? fix : null} cap={snarkCapRule(count)} streaming={changes.writing} stopPutsBack={changes.busy} wizard {share} saveName={packName.saved()} onrename={() => nameField?.focus()} draft={(k) => addItems({ id: '', name: '', blurb: '', prompts: [] }, k)} onsave={save} oncancel={cancel} onmore={hasKey() ? run : undefined}>
      {#snippet below()}<WizardChanges {changes} />{/snippet}
      {#snippet item(i: SnarkItem)}<WizardItem {i} />{/snippet}
    </Triage>
  {/if}
</Screen>

<style>
  .small { font-size: 0.9rem; }
  .field { display: flex; flex-direction: column; gap: var(--s-1); font-weight: 600; color: var(--text-dim); }
  .chips { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .chip { min-height: 44px; padding: 0 var(--s-4); border-radius: var(--r-pill); border: 1.5px solid var(--line-strong); background: var(--surface); font-weight: 600; }
  .chip.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 22%, var(--surface)); }
  .error { display: flex; flex-direction: column; gap: var(--s-2); align-items: flex-start; padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: color-mix(in srgb, var(--c-bad) 16%, var(--surface)); }
  .waiting { display: flex; align-items: center; gap: var(--s-2); color: var(--text-dim); }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); animation: pulse 1s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.3; transform: scale(0.7); } }
</style>
