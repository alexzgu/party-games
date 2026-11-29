<script lang="ts">
  import type { ShareChoice } from '../lib/shareChoice.svelte';
  import { DESCRIPTION_MAX, neutralDescription } from '../lib/library';
  import { getUsername } from '../lib/username';

  // The one line every screen that would publish a pack shows above its Save (Triage.svelte, and a
  // pack editor's Share): where it goes, under which username, with what description, and the
  // Private switch. With Private on it says the pack is not shared to Community (Fizzwick still
  // sees its cards when asked to work on it), and, for a pack the library already has, that
  // switching stops its updates (the public copy cannot be withdrawn). Adding to a pack that is
  // shared already sends the whole pack, so the line says so. A screen can say what goes in a few
  // words (`what`: a Big Board's "5 categories, 25 clues", an update's "143 words, with your edits
  // since"; `brief` on a phone), as part of the line's text: "Public (25 clues) as Sam:", an
  // update on a phone "All 143 words (edited) as Sam:". While it shows, it marks the choice
  // as on screen: only then can a save publish (`ShareChoice.onScreen`); each time it renders, it
  // records the description it shows and the content it shows it for (`ShareChoice.seen`), which
  // is what a share then sends.
  let { choice, onprivate, forNew = false, what = '', brief = '' }: {
    choice: ShareChoice;
    /** The screen can also save into one of the player's packs: the line says it is for a new pack only. */
    forNew?: boolean;
    /** What goes, in a few words, shown after where it goes ("5 categories, 25 clues"); none: nothing more is said. */
    what?: string;
    /** `what` for a phone's width, shorter ("25 clues"); none: `what`. */
    brief?: string;
    /** The switch was flipped; without this the choice itself takes it (a review saves it later). */
    onprivate?: (on: boolean) => void;
  } = $props();

  // The name the upload carries: the phone's username (a random one is given the first time).
  const username = getUsername();

  /** The description as the field shows it, and the content it is shown for. */
  const text = $derived(choice.text);
  const print = $derived(choice.print);

  $effect(() => choice.onScreen());
  $effect(() => choice.seen(text, print));

  /** The whole line in words, for its tip: a narrow screen may cut the username, or what goes. */
  const tip = $derived(what
    ? `Goes to Community as ${username}: ${what}.${choice.updates ? ' The whole pack goes, every card in it, not just these.' : ''}`
    : choice.updates ? 'The whole pack goes to Community, every card in it, not just these' : undefined);

  const PRIVATE_TIP = "Stays out of Community. Fizzwick still sees this pack's cards when you ask him to work on it.";

  function flip(e: Event & { currentTarget: HTMLInputElement }) {
    const on = e.currentTarget.checked;
    if (onprivate) onprivate(on);
    else choice.isPrivate = on;
  }
</script>

<div class="line" role="group" aria-label="Community sharing">
  {#if choice.isPrivate}
    {#if choice.wasShared}
      <span class="what" title="Not shared to Community. The copy already in Community stays as it is."><span class="long">Not shared to Community · </span><span class="warn">Already shared: this stops updates</span></span>
    {:else}
      <span class="what">Not shared to Community</span>
    {/if}
  {:else}
    <label class="what">
      <span class="as" data-tip={tip}>
        <span class="lead"><span class="long">{forNew ? 'A new pack is shared to Community' : choice.updates ? (what ? 'Whole pack to Community' : 'Whole pack shared to Community') : 'Shared to Community'}{what ? ` (${what})` : ''}</span><span class="short">{choice.updates && !forNew && what ? `All ${brief || what}` : `${forNew ? 'New pack public' : choice.updates ? 'Whole pack' : 'Public'}${what ? ` (${brief || what})` : ''}`}</span></span>
        <span class="who">as <b>{username}</b>:</span>
      </span>
      <input type="text" value={text} oninput={(e) => (choice.text = e.currentTarget.value)} maxlength={DESCRIPTION_MAX}
        placeholder={neutralDescription(choice.game)} autocomplete="off" enterkeyhint="done" aria-label="Description in Community" />
    </label>
  {/if}
  <label class="priv" data-tip={PRIVATE_TIP}>
    <input type="checkbox" role="switch" checked={choice.isPrivate} onchange={flip} />
    <span class="track" aria-hidden="true"><span class="thumb"></span></span>
    <span>Private</span>
  </label>
</div>

<style>
  .line { container-type: inline-size; display: flex; align-items: center; gap: var(--s-2); min-width: 0; font-size: 0.8rem; color: var(--text-faint); line-height: 1.2; }
  .what { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: var(--s-1); }
  /* Where it goes and what goes come first; a long username gives way before them, and they before the field does. */
  .as { flex: 0 1 auto; min-width: 0; display: flex; align-items: baseline; gap: 0.25em; }
  .as > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Never shrunk by a fraction of a pixel (which would cut its end): it gives way only once it alone is too long. */
  .lead { flex: none; max-width: 100%; }
  .who { flex: 0 1 auto; }
  .who b { color: var(--text-dim); font-weight: 600; }
  .short { display: none; }
  .warn { color: var(--c-pass); white-space: nowrap; }
  .what > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Compact: one line's height, never a full-size field. (16px text keeps iOS from zooming.) */
  .what input { flex: 1 0 4rem; min-width: 4rem; width: auto; min-height: 0; height: 28px; padding: 0 var(--s-2); border-radius: var(--r-sm); border-width: 1px; color: var(--text); }
  .priv { position: relative; flex: none; display: flex; align-items: center; gap: var(--s-1); cursor: pointer; color: var(--text-dim); font-weight: 600; }
  /* The switch's tap area: 44px tall and wider than it looks, invisibly; it grows up and to the
     sides only, never down over Save below the line. */
  .priv::before { content: ''; position: absolute; left: calc(-1 * var(--s-1)); right: calc(-1 * var(--s-2)); bottom: 0; height: 44px; }
  .priv input { position: absolute; opacity: 0; pointer-events: none; }
  .track { position: relative; width: 30px; height: 18px; border-radius: var(--r-pill); background: var(--bg-sunk); border: 1px solid var(--line-strong); transition: background var(--dur) ease; }
  .thumb { position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: var(--text-dim); transition: transform var(--dur) var(--ease-spring), background var(--dur) ease; }
  .priv input:checked + .track { background: var(--accent); border-color: var(--accent); }
  .priv input:checked + .track .thumb { transform: translateX(12px); background: var(--on-accent); }
  .priv input:focus-visible + .track { outline: 3px solid var(--accent); outline-offset: 2px; }
  /* A phone's width: the short words, so the field keeps room on one line. */
  /* A popup's width: the field gives a little more room to the words. */
  @container (max-width: 19rem) {
    .what input { flex-basis: 3rem; min-width: 3rem; }
  }
  @container (max-width: 26rem) {
    .long { display: none; }
    .short { display: inline; }
    .what .long { display: none; }
  }
</style>
