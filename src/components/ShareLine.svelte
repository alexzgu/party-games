<script lang="ts">
  import type { ShareChoice } from '../lib/shareChoice.svelte';
  import { DESCRIPTION_MAX, neutralDescription, STOPS_UPDATES } from '../lib/library';
  import { getUsername } from '../lib/username';

  // The one line every screen that would publish a pack shows above its Save (Triage.svelte for a
  // new pack, and a pack editor's Share): where it goes, under which username, with what
  // description, and the Private switch. With Private on it says the pack is not shared to
  // Community (Fizzwick still sees its cards when asked to work on it), and, for a pack the library
  // already has, that switching stops its updates (the public copy cannot be withdrawn). A screen
  // says what goes in a few words (`what`: packfile.ts `packPayload`, "40 cards", a Big Board's "5
  // categories, 25 clues"; `brief` on a phone), as part of the line's text: "[🌍 Public] (25 clues)
  // as Sam:". Whatever would publish, the line starts with a "🌍 Public" pill, and a private one
  // with a "🔒 Private" pill (a tip needs a mouse, so the line itself says where it goes). While it shows, it marks the choice as on screen: only
  // then can a save publish (`ShareChoice.onScreen`); each time it renders, it records the
  // description it shows and the content it shows it for (`ShareChoice.seen`), which is what a share
  // then sends.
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
  const descId = $props.id();

  /** The description as the field shows it, and the content it is shown for. */
  const text = $derived(choice.text);
  const print = $derived(choice.print);

  $effect(() => choice.onScreen());
  $effect(() => choice.seen(text, print));

  /** The whole line in words, for its tip (a mouse's): a narrow screen may cut the username, or what goes. */
  const tip = $derived(`${forNew ? 'A new pack goes' : 'Goes'} to Community as ${username}${what ? `: ${what}` : ''}.`);

  const PRIVATE_TIP = "Stays out of Community. Fizzwick still sees this pack's cards when you ask him to work on it.";

  function flip(e: Event & { currentTarget: HTMLInputElement }) {
    const box = e.currentTarget;
    if (onprivate) onprivate(box.checked);
    else choice.isPrivate = box.checked;
    // The switch shows the choice, never just the tap: one that could not be saved (no room) goes back.
    box.checked = choice.isPrivate;
  }
</script>

<div class="line" role="group" aria-label="Community sharing">
  {#if choice.isPrivate}
    <span class="what">
      <span class="pill priv-pill"><span aria-hidden="true">🔒</span> Private</span>
      {#if choice.wasShared}
        <span class="warn" title="Not shared to Community. The copy already in Community stays as it is.">{STOPS_UPDATES}</span>
      {:else}
        <span class="note" title="Not shared to Community">Only on this device</span>
      {/if}
    </span>
    <label class="priv" data-tip={PRIVATE_TIP}>
      <input type="checkbox" role="switch" checked={choice.isPrivate} onchange={flip} />
      <span class="track" aria-hidden="true"><span class="thumb"></span></span>
      <span>Private</span>
    </label>
  {:else}
    <label class="what" for={descId}>
      <span class="pill pub-pill"><span aria-hidden="true">🌍</span> Public</span>
      <span class="as" data-tip={tip}>
        <span class="lead"><span class="long">{forNew ? 'New pack to Community' : 'To Community'}{what ? ` (${what})` : ''}</span><span class="short">{forNew ? 'New pack' : ''}{what ? `${forNew ? ' ' : ''}(${brief || what})` : ''}</span></span>
        <span class="who">as <b>{username}</b>:</span>
      </span>
    </label>
    <label class="priv" data-tip={PRIVATE_TIP}>
      <input type="checkbox" role="switch" checked={choice.isPrivate} onchange={flip} />
      <span class="track" aria-hidden="true"><span class="thumb"></span></span>
      <span>Private</span>
    </label>
    <input id={descId} class="desc" type="text" value={text} oninput={(e) => (choice.text = e.currentTarget.value)} maxlength={DESCRIPTION_MAX}
      placeholder={neutralDescription(choice.game)} autocomplete="off" enterkeyhint="done" aria-label="Description in Community" />
  {/if}
</div>

<style>
  .line {
    container-type: inline-size;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s-1) var(--s-2);
    min-width: 0;
    width: 100%;
    font-size: 0.8rem;
    color: var(--text-faint);
    line-height: 1.25;
  }
  .what {
    flex: 0 1 auto;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s-1) var(--s-2);
  }
  /* Where it goes and what goes come first; a very long username clips only at the line edge. */
  .as {
    flex: 0 1 auto;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 0.25em;
  }
  .lead { flex: 0 1 auto; min-width: 0; overflow-wrap: break-word; }
  .who { flex: 0 1 auto; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .who b { color: var(--text-dim); font-weight: 600; }
  .short { display: none; }
  .warn, .note { flex: 1 1 auto; min-width: 0; overflow-wrap: break-word; }
  .warn { color: var(--c-pass); }
  /* Public or Private, first on the line and never cut: a small tinted pill. */
  .pill { flex: none; display: inline-flex; align-items: center; gap: 0.25em; padding: 2px var(--s-2); border-radius: var(--r-pill); font-weight: 700; white-space: nowrap; line-height: 1.3; }
  .pub-pill { background: color-mix(in srgb, var(--accent) 20%, var(--surface)); color: color-mix(in srgb, var(--accent) 55%, var(--text)); border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent); }
  .priv-pill { background: var(--surface-hi); color: var(--text-dim); border: 1px solid var(--line-strong); }
  /* Compact: one line's height, never a full-size field. (16px text in base.css keeps iOS from zooming.) */
  .desc {
    flex: 1 1 8rem;
    min-width: min(100%, 6rem);
    width: auto;
    min-height: 0;
    height: 32px;
    padding: 0 var(--s-2);
    border-radius: var(--r-sm);
    border-width: 1px;
    color: var(--text);
  }
  .priv {
    position: relative;
    flex: none;
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: var(--s-1);
    min-height: var(--tap-min);
    padding: 0 var(--s-1);
    cursor: pointer;
    color: var(--text-dim);
    font-weight: 600;
    white-space: nowrap;
  }
  .priv input { position: absolute; opacity: 0; pointer-events: none; }
  .track { position: relative; flex: none; width: 30px; height: 18px; border-radius: var(--r-pill); background: var(--bg-sunk); border: 1px solid var(--line-strong); transition: background var(--dur) ease; }
  .thumb { position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: var(--text-dim); transition: transform var(--dur) var(--ease-spring), background var(--dur) ease; }
  .priv input:checked + .track { background: var(--accent); border-color: var(--accent); }
  .priv input:checked + .track .thumb { transform: translateX(12px); background: var(--on-accent); }
  .priv input:focus-visible + .track { outline: 3px solid var(--accent); outline-offset: 2px; }
  /* Narrow phone or popup width: keep status pill + Private toggle clean on row 1, description full-width below. */
  @container (max-width: 26rem) {
    .long { display: none; }
    .short { display: inline; }
    .what { flex: 1 1 9rem; }
    .desc { flex: 1 0 100%; width: 100%; min-width: 0; height: 36px; }
  }
</style>
