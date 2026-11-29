<script lang="ts">
  // "Share" in a pack editor, beside "Export": the phone's own pack, as saved, into the Community
  // library (library.ts `canShare`, `shareByHand`). A pack that is shared, or private, shows the
  // same line as a review does (ShareLine: username, description, Private), so the player can
  // change its description or switch it to private later; a pack never shared shows it once
  // "Share" is tapped, with the one confirm step. Sharing needs the magic words, asked for here
  // when the phone has no pass. The library side marks the saved pack shared, with the description
  // it went with, once the share lands; the button then becomes a quiet "Shared in Community", or
  // "Share changes" once the pack has changed since. Leaving the screen, or switching Private on,
  // aborts a share still on its way (library.ts `publishPack`); one the server took anyway counts as
  // in Community ("Already shared: this stops updates" once private), never as shared, and so does one
  // another tab made private while this tab's upload was on its way: the line here then says so.
  // A save that adds to a pack (Add more, "Save to") never sends it: it offers "Share changes" here.
  // Private keeps the pack out of Community: nothing sends it until the switch is off again, and a
  // copy already in Community stays there, no longer updated. What goes is exactly what the line
  // showed, for the content it showed it for: the pack as the editor shows it (`pack`), which must be
  // the pack as saved. One that differs (changed in another tab since, or a save that failed) is
  // refused, and the screen then reloads the pack so the line shows it as it is now. While the
  // editor holds anything not saved (`waiting`, shareWait.ts), Share waits: under it, a change
  // that found no room says so; an edit still open says "Finish editing first." there only once the
  // player taps the waiting button or a share is held (`waitNote`), so nothing moves while they type.
  // Magic words said while Share waits hold the share for this pack: it goes once the edit is
  // saved or discarded, with the line on screen (`heldShare`); "Not now", Private or leaving drop it.
  import { onDestroy, tick, untrack } from 'svelte';
  import type { PackGameId } from '../app.config';
  import Button from './Button.svelte';
  import MagicWords from './MagicWords.svelte';
  import ShareLine from './ShareLine.svelte';
  import { hasKey } from '../lib/claude';
  import { canShare, cleanDescription, failureWords, hasPass, shareByHand, shareFailure, shareProblem, shareStatusNow } from '../lib/library';
  import { NO_ROOM, ownPack, packPayload, setPackPrivate, type AnyPack } from '../lib/packfile';
  import { editorChoice } from '../lib/shareChoice.svelte';
  import { FINISH_EDITING, heldShare, waitNote, type ShareWait } from '../lib/shareWait';
  import { sfx } from '../lib/sound';

  let { game, pack, waiting = '', onmarks, onreload }: {
    game: PackGameId;
    /** The pack as the editor shows it: a share goes only when it is the pack as saved, and each change of it reads the saved pack again. */
    pack: AnyPack;
    /** The editor holds something not saved (`shareWait`): nothing is shared until it is. */
    waiting?: ShareWait;
    /** The saved pack's marks or description changed (a share landed, Private switched): update the copy on screen from it (no saving). */
    onmarks?: (saved: AnyPack) => void;
    /** The saved pack changed somewhere else (a share was refused for it): show it as saved now (no saving). */
    onreload?: (saved: AnyPack) => void;
  } = $props();

  /** Bumped to read the saved pack again when nothing on screen changed (another tab changed it). */
  let reread = $state(0);
  // Every editor saves on each change, so reading the saved pack whenever the one on screen
  // changes keeps this in step; the share records (shareLog.svelte.ts) are reactive themselves.
  const saved = $derived.by(() => {
    JSON.stringify(pack);
    void reread;
    return canShare(game, pack) ? ownPack(game, pack.id) : undefined;
  });
  const status = $derived.by(() => {
    JSON.stringify(pack);
    return shareStatusNow(game, pack.id);
  });
  const isPrivate = $derived(saved?.private === true);
  /** What goes, in a few words, as every game says it ("143 words"; a Big Board's editor shows one category at a time). */
  const goes = $derived(saved ? packPayload(game, pack) : '');
  const goesBrief = $derived(saved ? packPayload(game, pack, true) : '');
  // The line is for the pack as saved, bound to the content on screen.
  // svelte-ignore state_referenced_locally
  const choice = editorChoice(game, () => saved, () => pack);
  $effect.pre(() => {
    const on = isPrivate;
    untrack(() => (choice.isPrivate = on));
  });
  /** The description on screen is not the one the library has. */
  const retyped = $derived(!!saved && saved.shared === true && choice.value.description !== cleanDescription(game, saved.blurb));
  /** A share asked for while Share waits: the id of the pack it is for, sent once nothing waits (`heldShare`). */
  let held = $state<string | null>(null);
  /** The player tapped Share while it waits for an open edit: the line under it says why, until the wait ends. */
  let tapped = $state(false);
  const problem = $derived.by(() => {
    const why = waitNote(waiting, tapped || held !== null);
    if (why) return why;
    const check = status === 'off' || status === 'sending' || (status === 'current' && !retyped) ? undefined : saved;
    return check ? shareProblem(game, pack) : null;
  });
  /** The in-place "Anyone can see it" step before a pack's first share. */
  let confirming = $state(false);
  /** Waiting for the magic words, to share as soon as they are said. */
  let asking = $state(false);
  let note = $state('');

  function start() {
    note = '';
    if (status === 'new' && !confirming) confirming = true;
    else go();
  }

  function go() {
    confirming = false;
    if (hasPass()) void send();
    else asking = true;
  }

  // Once the magic words are said here, the share carries on by itself: at once, or held until
  // the edit open in the editor is saved or discarded.
  $effect(() => {
    if (asking && hasPass()) {
      asking = false;
      untrack(() => (waiting ? (held = pack.id) : void send()));
    }
  });

  // The wait ends: a held share goes, once the line has rendered the pack as it is now (what is sent is what it showed).
  $effect(() => {
    const w = waiting;
    const next = heldShare(held, pack.id, w);
    untrack(() => {
      if (!w) tapped = false;
      if (next === 'drop') held = null;
      if (next === 'send') void tick().then(release);
    });
  });

  function release() {
    if (left || heldShare(held, pack.id, waiting) !== 'send') return;
    held = null;
    // The edit left the pack one the library would not take: the reason shows under the button instead.
    if (!problem) void send();
  }

  /** A tap on Share while it waits for an open edit: the line under it says why. */
  function tap() {
    if (waiting === 'editing') tapped = true;
  }

  /** The share this screen started, while it is on its way: leaving the screen stops it. */
  let going: AbortController | null = null;
  /** The screen has gone: a held share is dropped with it. */
  let left = false;
  onDestroy(() => { left = true; going?.abort(); });

  async function send() {
    if (status === 'sending' || waiting) return;
    const c = (going = new AbortController());
    const r = await shareByHand(game, pack.id, choice.value, c.signal);
    if (going === c) going = null;
    if (!r.ok) {
      // Stopped by Private, or taken just as another tab made it private: the line, read again, says what stays in Community.
      if (r.reason === 'stopped' || r.reason === 'madePrivate') {
        const now = ownPack(game, pack.id)?.private === true;
        note = now ? '' : failureWords(r.reason, 'share');
        if (now) reload();
        return;
      }
      note = r.reason === 'private' || r.reason === 'changed' ? failureWords(r.reason, 'share') : shareFailure(game, pack.id, r.reason);
      // Changed in another tab: the pack as saved now comes on screen, so the line describes it.
      if (r.reason === 'changed') reload();
      // An expired or refused pass was forgotten (library.ts): the words box comes back here.
      if (r.reason === 'pass') asking = true;
      return;
    }
    sfx.correct();
    choice.untype();
    marked();
  }

  /** Private switched: saved at once, as every editor change is; off again, the first share's confirm step follows. */
  function flip(on: boolean) {
    note = '';
    if (!setPackPrivate(game, pack.id, on)) { note = NO_ROOM; return; }
    choice.isPrivate = on;
    asking = false;
    held = null;
    confirming = !on;
    marked();
  }

  function marked() {
    const now = ownPack(game, pack.id);
    if (now) onmarks?.(now);
  }

  function reload() {
    reread++;
    const now = ownPack(game, pack.id);
    if (now) (onreload ?? onmarks)?.(now);
  }

  const LABEL: Record<string, string> = { new: 'Share', unsent: 'Share now', changed: 'Share changes', current: 'Share changes', sending: 'Sharing…' };
</script>

{#if saved && (isPrivate || status !== 'off')}
  <!-- The line stays while the magic words are asked for: a share goes only with it on screen. -->
  {@const line = isPrivate || status !== 'new' || confirming || asking || held !== null}
  <div class="share" class:wide={line}>
    {#if line}<ShareLine {choice} onprivate={flip} what={goes} brief={goesBrief} />{/if}
    {#if isPrivate}
      <!-- Nothing to send: the line says where it stays. -->
    {:else if status === 'current' && !retyped}
      <p class="done faint" role="status">✓ Shared in Community</p>
    {:else if confirming}
      <p class="small">Anyone can see and import it.</p>
      <div class="row">
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <span class="hold" class:waits={waiting === 'editing'} data-tip={waiting === 'editing' ? FINISH_EDITING : undefined} onclick={tap}>
          <Button size="sm" onclick={go} disabled={!!problem || !!waiting} tip={waiting === 'editing' ? FINISH_EDITING : 'Puts the pack in Community under your username'}>Share it</Button>
        </span>
        <Button size="sm" variant="ghost" onclick={() => (confirming = false)}>Cancel</Button>
      </div>
      {#if problem}<p class="faint small">{problem}</p>{/if}
    {:else}
      {#if status === 'changed' || retyped}<p class="done faint">Shared in Community · changed since</p>
      {:else if status === 'unsent'}<p class="done faint">This phone has no record of sharing it.</p>{/if}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <span class="hold" class:waits={waiting === 'editing'} data-tip={waiting === 'editing' ? FINISH_EDITING : undefined} onclick={tap}>
        <Button variant="secondary" size="sm" onclick={start} disabled={status === 'sending' || !!problem || !!waiting || asking || held !== null} tip={waiting === 'editing' ? FINISH_EDITING : status === 'changed' || retyped ? 'Updates the copy in Community with your changes' : 'Puts this pack in Community for anyone to import'}>{LABEL[status]}</Button>
      </span>
      {#if problem}<p class="faint small">{problem}</p>{/if}
    {/if}
    {#if asking}
      {#if hasKey()}<p class="faint small">Sharing needs the magic words; this phone uses the host's key.</p>
      {:else}<MagicWords intro="Sharing needs the magic words. Say the ones the host told you:" />{/if}
    {/if}
    {#if asking || held !== null}<Button size="sm" variant="ghost" onclick={() => { asking = false; held = null; }}>Not now</Button>{/if}
    {#if note}<p class="bad small" role="status">{note}</p>{/if}
  </div>
{/if}

<style>
  .share { display: flex; flex-direction: column; align-items: flex-start; gap: var(--s-2); }
  /* With its line, the share takes the whole row under the pack's other actions. */
  .share.wide { flex: 1 0 100%; order: 1; }
  .share :global(.line) { align-self: stretch; }
  .row { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  /* While Share waits for an open edit, a tap on it lands here, so the line under it can say why. */
  .hold { display: flex; }
  .hold.waits :global(.btn) { pointer-events: none; }
  .share p { margin: 0; }
  .small, .done { font-size: 0.9rem; }
  .bad { color: var(--bad-ink); font-weight: 600; }
</style>
