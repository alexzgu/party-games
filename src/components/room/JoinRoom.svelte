<script lang="ts">
  import { onMount, untrack, type Component } from 'svelte';
  import { gameName, type GameId } from '../../app.config';
  import Screen from '../Screen.svelte';
  import Button from '../Button.svelte';
  import FaceField from '../FaceField.svelte';
  import HowTo from '../HowTo.svelte';
  import ConnectionLink from './ConnectionLink.svelte';
  import { back } from '../../lib/router.svelte';
  import { unlockAudio } from '../../lib/sound';
  import { warmTurnServers } from '../../lib/room/broker';
  import { cleanCode, isCode } from '../../lib/room/code';
  import { takeAutoJoin } from '../../lib/room/directory';
  import { joinName, keepTypedName, typedName } from '../../lib/username';
  import { isSpectatorJoin, SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
  import type { BaseView, PhoneLink } from '../../lib/room/phone-link.svelte';

  // Every room game's way in, until the host's first screen arrives. From a QR code the room is
  // known, so it shows the code and asks only for a name; otherwise the code comes first. While it
  // looks for the host the form gives way to one line saying so. A reason from the host (name taken,
  // wrong code, removed) shows above the form. A name typed here is there for the next room too.
  let { game, phone, nameMax, rules: Rules, code: initial, fixed, allowSpectate = false, apart = false }: {
    game: GameId; phone: PhoneLink<{ t: string }, BaseView>; nameMax: number; rules: Component; code: string;
    /** A demo page: nothing joins. */
    fixed: boolean;
    allowSpectate?: boolean;
    /** The address names another room than the one `phone` is in: this form is not about that one. */
    apart?: boolean;
  } = $props();
  let code = $state(untrack(() => cleanCode(initial)));
  /** The room is known (a scanned code): shown, not asked. */
  let known = $state(untrack(() => isCode(cleanCode(initial))));
  const mine = $derived(!fixed && !apart);
  // The phone's name, or after a refused join what was typed for it, so it can be fixed.
  let name = $state(untrack(() => joinName(nameMax, mine && phone.stopped && phone.me?.name !== SPECTATOR_JOIN_NAME ? phone.me?.name : '')));
  /** Nobody has typed a name on this phone yet: the one shown is made up. */
  const madeUp = !typedName();
  // Trying, or connected and waiting for the host's first screen.
  const joining = $derived(mine && phone.link !== 'idle' && phone.link !== 'stopped');
  const reserved = $derived(isSpectatorJoin(name));
  const ready = $derived(!reserved && isCode(code) && !!name.trim() && !joining);

  function enter(as: string) {
    if (fixed || joining || !isCode(code)) return;
    unlockAudio(); // the join tap is the gesture iOS needs: the game's sounds play on this phone later
    phone.join(code, as);
  }
  function join() {
    if (!ready) return;
    if (!fixed) keepTypedName(name, nameMax);
    enter(name.trim());
  }
  function changeRoom() {
    known = false;
    code = '';
  }

  onMount(() => {
    if (fixed) return;
    warmTurnServers();
    const clean = cleanCode(initial);
    if (!isCode(clean)) return;
    const ticket = takeAutoJoin(game, clean);
    if (!ticket) return;
    code = clean;
    known = true;
    if (ticket.spectator && allowSpectate) {
      phone.join(clean, SPECTATOR_JOIN_NAME, { waitHost: true });
      return;
    }
    const who = ticket.name.trim().slice(0, nameMax) || name.trim();
    if (who && !isSpectatorJoin(who)) {
      name = who;
      keepTypedName(who, nameMax);
      phone.join(clean, who, { waitHost: true });
    }
  });
</script>

<Screen title={joining ? `Joining ${phone.me?.code ?? ''}` : `Join ${gameName(game)}`} onback={() => { if (mine) phone.leave(); back(`/${game}`); }}>
  {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
  {#if joining}
    <div class="wait pop-in" role="status">
      <div class="spinner" aria-hidden="true"></div>
      <p class="big">Finding the room…</p>
      {#if phone.trouble}<p class="muted">{phone.trouble}</p>{/if}
    </div>
  {:else}
    <form onsubmit={(e) => { e.preventDefault(); join(); }}>
      {#if mine && phone.stopped}<p class="stopped pop-in" role="alert">{phone.stopped}</p>{/if}
      {#if known}
        <div class="room">
          <span>Room</span><b>{code}</b>
          <button type="button" onclick={changeRoom}>Other room</button>
        </div>
      {:else}
        <label class="field">
          <span>Room code</span>
          <input class="code" type="text" value={code} maxlength={6} oninput={(e) => {
            code = cleanCode(e.currentTarget.value);
            e.currentTarget.value = code;
          }} placeholder="ABCD" autocapitalize="characters" autocomplete="off" spellcheck="false" enterkeyhint="next" />
        </label>
        <p class="faint hint">The host has it. Scanning their QR code fills it in.</p>
      {/if}
      <FaceField {name}>
        <label class="field">
          <span>Your name</span>
          <input type="text" bind:value={name} maxlength={nameMax} autocomplete="nickname" autocapitalize="words" enterkeyhint="go" onfocus={(e) => { if (madeUp) e.currentTarget.select(); }} />
        </label>
      </FaceField>
      {#if reserved}<p role="status">👀 is for spectators. Choose another name to play.</p>
      {:else if madeUp}<p class="faint hint">Type your own, or be {name.trim() || 'a mystery'} tonight.</p>{/if}
      <!-- Enter in a box joins: the big button is outside the form. -->
      <button class="sr-only" disabled={!ready} tabindex="-1" aria-hidden="true">Join</button>
    </form>
  {/if}
  <ConnectionLink onchange={() => { if (joining && phone.me) phone.join(phone.me.code, phone.me.name); }} />
  {#snippet actions()}
    {#if joining}
      <Button variant="secondary" onclick={() => phone.leave()}>Cancel</Button>
    {:else}
      {#if allowSpectate}
        <Button variant="ghost" disabled={!isCode(code)} onclick={() => enter(SPECTATOR_JOIN_NAME)} tip="Watch the table view on this screen without taking a seat">👀 Watch as spectator</Button>
      {/if}
      <Button size="lg" disabled={!ready} onclick={join}>Join</Button>
    {/if}
  {/snippet}
</Screen>

<style>
  form { display: flex; flex-direction: column; gap: var(--s-4); }
  .field { display: flex; flex-direction: column; gap: var(--s-2); font-weight: 700; color: var(--text-dim); }
  .field input { min-height: 52px; font-weight: 700; font-size: 1.15rem; color: var(--text); }
  .field .code { font-family: var(--font-display); font-weight: 800; font-size: 2.4rem; letter-spacing: 0.3em; text-transform: uppercase; text-align: center; padding: var(--s-3); }
  .code::placeholder { color: var(--text-faint); opacity: 0.5; }
  .room {
    display: flex; align-items: center; gap: var(--s-3); padding: var(--s-2) var(--s-2) var(--s-2) var(--s-4); border-radius: var(--r-md);
    background: color-mix(in srgb, var(--accent) 16%, var(--surface)); color: var(--text-dim); font-weight: 700;
  }
  .room b { flex: 1; font-family: var(--font-display); font-weight: 800; font-size: 1.8rem; letter-spacing: 0.14em; color: var(--text); }
  .room button { min-height: 44px; padding: 0 var(--s-3); border: 0; background: transparent; color: var(--text-dim); font-weight: 600; font-size: 0.9rem; text-decoration: underline; text-underline-offset: 3px; }
  .stopped { margin: 0; padding: var(--s-3) var(--s-4); border-radius: var(--r-md); font-weight: 700; line-height: 1.4;
    background: color-mix(in srgb, var(--c-pass) 14%, var(--surface)); border: 1.5px solid color-mix(in srgb, var(--c-pass) 45%, transparent); }
  .hint { margin: calc(-1 * var(--s-2)) 0 0; font-size: 0.9rem; }
  .wait { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--s-4); text-align: center; padding: var(--s-6) 0; }
  .big { margin: 0; font-family: var(--font-display); font-weight: 800; font-size: 1.4rem; }
  .spinner { width: 56px; height: 56px; border-radius: 50%; border: 6px solid var(--surface-hi); border-top-color: var(--accent); animation: spin 0.9s linear infinite; }
  @keyframes spin { to { transform: rotate(1turn); } }
</style>
