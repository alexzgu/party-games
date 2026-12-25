<script lang="ts">
  import type { Component } from 'svelte';
  import { gameName, type GameId } from '../../app.config';
  import Screen from '../Screen.svelte';
  import Button from '../Button.svelte';
  import FaceField from '../FaceField.svelte';
  import HowTo from '../HowTo.svelte';
  import ConnectionLink from './ConnectionLink.svelte';
  import { back } from '../../lib/router.svelte';
  import { unlockAudio } from '../../lib/sound';
  import { cleanCode, isCode } from '../../lib/room/code';
  import { joinName } from '../../lib/username';
  import { isSpectatorJoin, SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
  import type { BaseView, PhoneLink } from '../../lib/room/phone-link.svelte';

  // A table game's join form (Go Fish, Big 2): the room code and the player's name.
  let { game, phone, nameMax, rules: Rules, code: initial, fixed, allowSpectate = false }: {
    game: GameId; phone: PhoneLink<{ t: string }, BaseView>; nameMax: number; rules: Component; code: string; fixed: boolean; allowSpectate?: boolean;
  } = $props();
  // svelte-ignore state_referenced_locally
  let code = $state(cleanCode(initial));
  // The phone's username, or after a refused join what was typed for it, so it can be fixed.
  // svelte-ignore state_referenced_locally
  let name = $state(joinName(nameMax, phone.stopped && phone.me?.name !== SPECTATOR_JOIN_NAME ? phone.me?.name : ''));
  // Trying, or connected and waiting for the host's first screen: one Join is enough.
  const joining = $derived(!fixed && phone.link !== 'idle' && phone.link !== 'stopped');
  const reserved = $derived(isSpectatorJoin(name));
  const ready = $derived(!reserved && isCode(code) && !!name.trim() && !joining);
  const canSpectate = $derived(allowSpectate && isCode(code) && !joining);
</script>

<Screen title="Join {gameName(game)}" onback={() => { if (!fixed) phone.leave(); back(`/${game}`); }}>
  {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
  <form onsubmit={(e) => {
    e.preventDefault();
    if (!ready || fixed) return;
    unlockAudio(); // the join tap is the gesture iOS needs: the game's sounds play on this phone later
    phone.join(code, name.trim());
  }}>
    {#if !fixed && (phone.stopped || phone.trouble)}<p role="status">{phone.stopped || phone.trouble}</p>{/if}
    <label>Room code <input type="text" value={code} maxlength={6} oninput={(e) => {
      code = cleanCode(e.currentTarget.value);
      e.currentTarget.value = code;
    }} placeholder="ABCD" autocapitalize="characters" autocomplete="off" /></label>
    <FaceField {name}><label>Your name <input type="text" bind:value={name} maxlength={nameMax} autocomplete="nickname" /></label></FaceField>
    {#if reserved}<p role="status">👀 is for spectators. Choose another name to play.</p>{/if}
    <button class="join" disabled={!ready}>{joining ? 'Joining…' : 'Join'}</button>
    {#if allowSpectate}
      <Button variant="secondary" disabled={!canSpectate} onclick={() => { if (canSpectate && !fixed) { unlockAudio(); phone.join(code, SPECTATOR_JOIN_NAME); } }} tip="Watch the table view on this screen without taking a seat">
        👀 Watch as spectator
      </Button>
    {/if}
    {#if joining}<Button variant="secondary" onclick={() => phone.leave()}>Cancel</Button>{/if}
  </form>
  <ConnectionLink onchange={() => { if (joining && phone.me) phone.join(phone.me.code, phone.me.name); }} />
</Screen>

<style>
  form, label { display: grid; gap: var(--s-2); }
  form { gap: var(--s-4); }
  input, .join { min-height: 44px; }
  .join { background: var(--accent); color: var(--on-accent); border-radius: var(--r-md); font-weight: 800; }
</style>
