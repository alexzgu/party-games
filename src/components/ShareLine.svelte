<script lang="ts">
  import type { ShareChoice } from '../lib/shareChoice.svelte';
  import { DESCRIPTION_MAX, neutralDescription } from '../lib/library';
  import { getUsername } from '../lib/username';

  // The one line every screen that would publish a pack shows above its Save (Triage.svelte, and a
  // pack editor's Share): where it goes, under which username, with what description, and the
  // Private switch. With Private on it says the pack stays on this phone, and, for a pack the
  // library already has, that switching stops its updates (the public copy cannot be withdrawn).
  let { choice, onprivate }: {
    choice: ShareChoice;
    /** The switch was flipped; without this the choice itself takes it (a review saves it later). */
    onprivate?: (on: boolean) => void;
  } = $props();

  // The name the upload carries: the phone's username (a random one is given the first time).
  const username = getUsername();

  function flip(e: Event & { currentTarget: HTMLInputElement }) {
    const on = e.currentTarget.checked;
    if (onprivate) onprivate(on);
    else choice.isPrivate = on;
  }
</script>

<div class="line" role="group" aria-label="Community sharing">
  {#if choice.isPrivate}
    {#if choice.wasShared}
      <span class="what" title="Only on this phone. The copy already in Community stays as it is."><span class="long">Only on this phone · </span><span class="warn">Already shared: this stops updates</span></span>
    {:else}
      <span class="what">Only on this phone</span>
    {/if}
  {:else}
    <label class="what">
      <span class="as"><span class="long">Shared to Community</span><span class="short">Public</span> as <b>{username}</b>:</span>
      <input type="text" value={choice.text} oninput={(e) => (choice.text = e.currentTarget.value)} maxlength={DESCRIPTION_MAX}
        placeholder={neutralDescription(choice.game)} autocomplete="off" enterkeyhint="done" aria-label="Description in Community" />
    </label>
  {/if}
  <label class="priv" data-tip="Keeps this pack on this phone only">
    <input type="checkbox" role="switch" checked={choice.isPrivate} onchange={flip} />
    <span class="track" aria-hidden="true"><span class="thumb"></span></span>
    <span>Private</span>
  </label>
</div>

<style>
  .line { container-type: inline-size; display: flex; align-items: center; gap: var(--s-2); min-width: 0; font-size: 0.8rem; color: var(--text-faint); line-height: 1.2; }
  .what { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: var(--s-1); }
  /* A long username gives way before the field does. */
  .as { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .as b { color: var(--text-dim); font-weight: 600; }
  .short { display: none; }
  .warn { color: var(--c-pass); }
  /* Compact: one line's height, never a full-size field. (16px text keeps iOS from zooming.) */
  .what input { flex: 1 0 4rem; min-width: 4rem; width: auto; min-height: 0; height: 28px; padding: 0 var(--s-2); border-radius: var(--r-sm); border-width: 1px; color: var(--text); }
  .priv { position: relative; flex: none; display: flex; align-items: center; gap: var(--s-1); cursor: pointer; color: var(--text-dim); font-weight: 600; }
  /* The switch's tap area: 44px tall and wider than it looks, invisibly. */
  .priv::before { content: ''; position: absolute; inset: calc((44px - 100%) / -2) calc(-1 * var(--s-2)); min-height: 44px; }
  .priv input { position: absolute; opacity: 0; pointer-events: none; }
  .track { position: relative; width: 30px; height: 18px; border-radius: var(--r-pill); background: var(--bg-sunk); border: 1px solid var(--line-strong); transition: background var(--dur) ease; }
  .thumb { position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: var(--text-dim); transition: transform var(--dur) var(--ease-spring), background var(--dur) ease; }
  .priv input:checked + .track { background: var(--accent); border-color: var(--accent); }
  .priv input:checked + .track .thumb { transform: translateX(12px); background: var(--on-accent); }
  .priv input:focus-visible + .track { outline: 3px solid var(--accent); outline-offset: 2px; }
  /* A phone's width: the short words, so the field keeps room on one line. */
  @container (max-width: 26rem) {
    .long { display: none; }
    .short { display: inline; }
    .what .long { display: none; }
  }
</style>
