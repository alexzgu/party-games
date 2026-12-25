<script lang="ts" generics="T, A = T">
  import { untrack, type Snippet } from 'svelte';
  import Button from './Button.svelte';
  import LinkButton from './LinkButton.svelte';
  import WizardStatus from './WizardStatus.svelte';
  import WizardNote from './WizardNote.svelte';
  import FixList from './FixList.svelte';
  import FixBox from './FixBox.svelte';
  import ShareLine from './ShareLine.svelte';
  import type { ShareChoice } from '../lib/shareChoice.svelte';
  import type { CardFix } from '../lib/cardFix.svelte';
  import { CapArrivals, countsOf, gotLine, overLine, roomLeft, topLabel, type CapRule } from '../lib/overCap';
  import { listedPack, packPayload, partsOf, type AnyPack } from '../lib/packfile';

  // Review loop for generated items: everything starts kept; tap to drop the duds.
  // Items stream in while the model is still writing.
  let {
    items,
    keyOf,
    item,
    streaming = false,
    wizard,
    saveLabel = 'Save',
    onsave,
    oncancel,
    onmore,
    dropped = $bindable(new Set<string>()),
    below,
    stopPutsBack = false,
    cap = null,
    cut = false,
    fix = null,
    share = null,
    draft,
    saveName,
    onrename,
  }: {
    items: T[];
    keyOf: (t: T) => string;
    item: Snippet<[T]>;
    streaming?: boolean;
    /** Fizzwick wrote these (not a pasted list): the note that he can be wrong shows over them. */
    wizard: boolean;
    /** What the main button says before the count, when a step follows instead of a save. */
    saveLabel?: string;
    onsave: (kept: T[]) => void;
    oncancel: () => void;
    /** "More": another batch; with `count`, "Top up": exactly that many of the main list, under the same cap. */
    onmore?: (count?: number) => void;
    /** Keys of the dropped items; bound by a screen that puts marks back (Undo of a change). */
    dropped?: Set<string>;
    /** Shown under the list ("Ask for changes", which hides its box while Fizzwick writes). */
    below?: Snippet;
    /** A change is writing: Stop brings back the list from before, instead of keeping what is written so far, and what arrives replaces the list (never crossed out for the cap). */
    stopPutsBack?: boolean;
    /** The player's cap on Fizzwick's run (none: no cap, or a pasted list): items past it come crossed out. */
    cap?: CapRule<T> | null;
    /** The last reply was cut off by the token limit: a quiet note says so. */
    cut?: boolean;
    /** "Fix": mark cards and have Fizzwick rewrite just those (a wizard review only). */
    fix?: CardFix<T, A> | null;
    /** What saving a new pack shares to Community: its line shows above Save whenever saving would publish. */
    share?: ShareChoice | null;
    /** The new pack the kept items save as, for what the line says goes; none: the kept items as the game's one list. */
    draft?: (kept: T[]) => AnyPack;
    /** The name a new pack saves under: one line above Save says it ("Saving as …"). */
    saveName?: string;
    /** "Rename" beside that line: takes the player to the name field. */
    onrename?: () => void;
  } = $props();
  // A review starts with its own share choice: nothing typed, and Private off, from an earlier one.
  untrack(() => share?.reset());
  /** Fizzwick is writing here: the screen's run, a change, or a fix. */
  const writing = $derived(streaming || !!fix?.busy);
  /**
   * Another writer than the fix (a run, More, a change). A maker's `streaming` counts the fix too
   * (its changes wait for it), and a fix never starts while another writes.
   */
  const other = $derived(streaming && !fix?.busy);
  // Another run replaces the list: the last fix is settled and Fix mode ends.
  $effect(() => {
    if (other) untrack(() => { if (fix?.on) fix.toggleMode(); fix?.settle(); });
  });
  function leaveFix() {
    fix?.settle();
    fix?.toggleMode();
  }
  const kept = $derived(items.filter((t) => !dropped.has(keyOf(t))));
  /** The new pack Save would write, while saving would publish it: what the line says goes (`packPayload`). */
  const goes = $derived(share?.shows ? (draft ? draft(kept) : listedPack(share.game, kept)) : null);
  /** Too long for one pack: the save splits it into this many and publishes none of them (`ShareChoice.saved`). */
  const parts = $derived(share && goes ? partsOf(share.game, goes) : 1);

  /** Keys crossed out on arrival for being past the cap; they show under the divider. */
  let overflow = $state(new Set<string>());
  /** "Keep all" was tapped: nothing more is crossed out for the cap. */
  let keepAll = $state(false);
  /** Warn once before asking Fizzwick for more when he already stopped naturally on strong matches. */
  let warnMore = $state(false);

  /**
   * Fizzwick stopped short of the player's cap on his own (no cap: any time he stopped): only then
   * does More warn that he already gave his strongest. A run that simply reached the cap did not.
   */
  const short = $derived.by(() => {
    if (!cap) return true;
    const main = Object.keys(cap.caps)[0] ?? 'all';
    return (countsOf(items, cap)[main] ?? 0) < (cap.caps[main] ?? Infinity);
  });

  function askMore() {
    if (!onmore || writing) return;
    if (!cut && items.length > 0 && short && !warnMore) {
      warnMore = true;
      return;
    }
    warnMore = false;
    onmore();
  }
  /** Items new on screen, judged against the cap once (not reactive: only arrivals are judged). */
  const arrivals = new CapArrivals();
  /** A first run, More or Top up is writing: the only arrivals the cap crosses out (a change or a fix brings replacements). */
  const byRun = $derived(streaming && !stopPutsBack && !fix?.busy);
  $effect(() => {
    const list = items.slice();
    untrack(() => {
      const past = arrivals.arrive(list, dropped, keyOf, keepAll ? null : cap, byRun);
      if (!past.length) return;
      dropped = new Set([...dropped, ...past]);
      overflow = new Set([...overflow, ...past]);
    });
  });
  const past = $derived(cap ? items.filter((t) => overflow.has(keyOf(t))) : []);
  const within = $derived(past.length ? items.filter((t) => !overflow.has(keyOf(t))) : items);
  const topOn = $derived(past.length > 0 && past.every((t) => dropped.has(keyOf(t))));
  const room = $derived(cap && !past.length && items.length ? roomLeft(items, dropped, keyOf, cap) : 0);

  function top() {
    keepAll = false;
    dropped = new Set([...dropped, ...past.map(keyOf)]);
  }
  function all() {
    keepAll = true;
    const out = new Set(past.map(keyOf));
    dropped = new Set([...dropped].filter((k) => !out.has(k)));
  }

  function toggle(t: T) {
    const k = keyOf(t);
    const next = new Set(dropped);
    next.has(k) ? next.delete(k) : next.add(k);
    dropped = next;
  }
</script>

<div class="triage">
  {#if fix?.on || !wizard}
    <p class="count" aria-live="polite">
      {#if fix?.on}
        <span class="grow">{#if fix.busy}Fixing… {/if}<b>{fix.picked.length}</b> picked · tap the ones to fix</span>
        {#if !fix.busy}<LinkButton onclick={leaveFix} tip="Back to keeping and dropping">Done</LinkButton>{/if}
      {:else}
        <span class="grow"><b>{kept.length}</b> kept · {items.length - kept.length} dropped · tap to toggle</span>
      {/if}
    </p>
  {:else}
    <WizardStatus writing={other} got={items.length} done="Here you go!">
      {#if items.length}
        <span class="tally">
          <span class="grow" aria-live="polite"><b>{kept.length}</b> kept{#if items.length > kept.length} · {items.length - kept.length} dropped{/if}. Tap any you don’t want.</span>
          {#if fix && !writing}<LinkButton onclick={() => fix.toggleMode()} tip="Mark cards for Fizzwick to rewrite">Fix some</LinkButton>{/if}
        </span>
      {/if}
    </WizardStatus>
  {/if}
  {#if wizard && items.length}<WizardNote />{/if}
  {#snippet chips(list: T[])}
    <ul class="list">
      {#each list as t (keyOf(t))}
        <li class="pop-in">
          <button class="chip" class:off={dropped.has(keyOf(t))} onclick={() => toggle(t)} aria-pressed={!dropped.has(keyOf(t))}>
            {@render item(t)}
          </button>
        </li>
      {/each}
    </ul>
  {/snippet}
  {#if fix?.on}
    <FixList {items} {keyOf} {item} {fix} {dropped} />
    <FixBox {fix} />
  {:else}
    {@render chips(within)}
    {#if past.length && cap}
      <p class="divider" role="separator"><span>{overLine(cap)}</span></p>
      {@render chips(past)}
    {/if}
    {#if cut && !streaming}<p class="quiet">Fizzwick ran out of room. Tap More for the rest.</p>{/if}
    {#if below}{@render below()}{/if}
  {/if}
  <div class="actions">
    {#if past.length && cap && !fix?.on}
      <p class="quiet capline" role="group" aria-label={overLine(cap)}>
        <LinkButton onclick={top} pressed={topOn} tip="Keeps the first ones, his best, up to your cap">{topLabel(cap)}</LinkButton>
        <LinkButton onclick={all} pressed={!topOn && keepAll} tip="Keeps these past your cap too">Keep all</LinkButton>
      </p>
    {:else if room > 0 && cap && !writing && !fix?.on}
      <p class="quiet capline">
        <span>{gotLine(items, dropped, keyOf, cap)}</span>
        {#if onmore}<LinkButton onclick={() => onmore(room)} tip="Asks Fizzwick for the missing ones">Top up</LinkButton>{/if}
      </p>
    {/if}
    {#if share && goes && parts > 1}<p class="quiet">Too many for one pack: saved as {parts} packs on this phone, not shared</p>
    {:else if share && goes}<ShareLine choice={share} what={packPayload(share.game, goes)} brief={packPayload(share.game, goes, true)} />{/if}
    {#if warnMore && !writing}
      <div class="exhaust" role="status">
        <p>Fizzwick already stopped after his strongest matches for this topic. Asking for more may pad with weaker or stretched picks.</p>
        <div class="row">
          <Button size="sm" variant="secondary" onclick={askMore}>Conjure more anyway</Button>
          <Button size="sm" variant="ghost" onclick={() => (warnMore = false)}>Never mind</Button>
        </div>
      </div>
    {/if}
    {#if saveName}
      <p class="quiet saveas">
        <span class="as">Saving as “<b>{saveName}</b>”</span>
        {#if onrename}<LinkButton onclick={onrename} tip="Change the pack's name">Rename</LinkButton>{/if}
      </p>
    {/if}
    <Button onclick={() => onsave(kept)} disabled={kept.length === 0 || writing} size="lg" tip="Keeps these and leaves out the dropped ones">{saveLabel} {kept.length}</Button>
    <div class="row">
      {#if onmore}<Button variant="secondary" onclick={askMore} disabled={writing} tip="Asks Fizzwick for another batch to add to these">More</Button>{/if}
      <Button variant="ghost" onclick={() => (fix?.busy ? fix.stop() : oncancel())} tip={fix?.busy ? 'Stops Fizzwick; your cards stay as they were' : streaming ? (stopPutsBack ? 'Stops Fizzwick and brings back your list as it was' : 'Stops Fizzwick; what is written so far stays') : 'Throws all of these away and goes back'}>{writing ? 'Stop' : 'Discard all'}</Button>
    </div>
  </div>
</div>

<style>
  .triage { display: flex; flex-direction: column; gap: var(--s-3); }
  .count { color: var(--text-dim); display: flex; align-items: center; gap: var(--s-2); }
  .grow { flex: 1 1 auto; }
  .tally { display: flex; align-items: center; gap: var(--s-2); color: var(--text-dim); font-size: 0.92rem; font-weight: 500; }
  .list { list-style: none; padding: 0; margin: 0; display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .chip { min-height: 44px; padding: var(--s-2) var(--s-4); border-radius: var(--r-md); border: 1.5px solid var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, var(--surface)); text-align: left; transition: all var(--dur-fast) ease; }
  .chip.off { border-color: var(--line); background: transparent; color: var(--text-faint); text-decoration: line-through; }
  .actions { position: sticky; bottom: 0; padding: var(--s-3) 0 calc(var(--safe-bottom) + var(--s-3)); background: linear-gradient(to top, var(--bg) 75%, transparent); display: flex; flex-direction: column; gap: var(--s-2); }
  .row { display: flex; gap: var(--s-2); }
  .quiet { margin: 0; color: var(--text-faint); font-size: 0.85rem; line-height: 1.35; }
  .capline { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-1) var(--s-3); margin-top: calc(-1 * var(--s-2)); padding-top: var(--s-2); background: var(--bg); }
  .saveas { display: flex; align-items: center; gap: var(--s-2); min-width: 0; }
  .saveas .as { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .saveas b { color: var(--text-dim); font-weight: 600; }
  .divider { display: flex; align-items: center; gap: var(--s-2); margin: 0; color: var(--text-faint); font-size: 0.8rem; }
  .divider::before, .divider::after { content: ''; flex: 1; border-top: 1px solid var(--line); }
  .exhaust {
    padding: var(--s-3); border-radius: var(--r-md);
    background: color-mix(in srgb, var(--c-pass) 14%, var(--surface)); border: 1.5px solid color-mix(in srgb, var(--c-pass) 45%, var(--line));
    display: flex; flex-direction: column; gap: var(--s-2);
  }
  .exhaust p { margin: 0; font-size: 0.9rem; color: var(--text); }
</style>
