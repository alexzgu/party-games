<script lang="ts">
  import { onDestroy, untrack, type Component, type Snippet } from 'svelte';
  import { gameName, type GameId } from '../../app.config';
  import Button from '../Button.svelte';
  import HowTo from '../HowTo.svelte';
  import Screen from '../Screen.svelte';
  import ConnectionLink from './ConnectionLink.svelte';
  import JoinRoom from './JoinRoom.svelte';
  import Qr from './Qr.svelte';
  import SeatWait from './SeatWait.svelte';
  import { brokerSetting } from '../../lib/room/broker';
  import { DUET_NAME_MAX, type Duet } from '../../lib/room/duet.svelte';
  import { joinLink } from '../../lib/room/look';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { back, route } from '../../lib/router.svelte';
  import { holdAwake } from '../../lib/wakelock';

  // An arcade game for two, a phone each: the phone that opened the room shows its code until the
  // friend is in, the other one the join form; then both show the game (`children`). Leaving the
  // page leaves the room.
  let { game, duet, joining, rules, children }: { game: GameId; duet: Duet; joining: boolean; rules: Component; children: Snippet } = $props();

  const wanted = $derived(route.params.get('code') ?? '');
  untrack(() => { if (joining) duet.visit(wanted); else void duet.open(); });
  onDestroy(() => duet.close());
  $effect(() => holdAwake());

  let brokerChanged = $state(0);
  const link = $derived.by(() => { void brokerChanged; return joinLink(game, duet.code, brokerSetting()); });
  const playing = $derived(!!duet.friend && !(joining && duet.phone.stopped));
</script>

{#if joining}<SeatWait link={duet.phone} />{/if}

{#if playing}
  {@render children()}
{:else if joining}
  {#key wanted}<JoinRoom {game} phone={duet.phone} nameMax={DUET_NAME_MAX} {rules} code={wanted || duet.phone.me?.code || ''} fixed={false} />{/key}
{:else}
  {@const Rules = rules}
  <Screen title={gameName(game)} onback={() => back(`/${game}`)}>
    {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
    <div class="room">
      {#if duet.gone}<p role="status">{duet.gone} left.</p>{/if}
      <h2>Scan with the other phone</h2>
      {#if duet.host.elsewhere}<p role="status">{ELSEWHERE}</p>
      {:else}
        <div class="code-box"><Qr text={link} label="QR code to join room {duet.code}" size={220} /></div>
        <strong aria-label="Room code {duet.code.split('').join(' ')}">{duet.code}</strong>
        <p class="muted">Or open {gameName(game)} there, tap Join and type the code.</p>
        {#if duet.host.status !== 'open'}<p role="status">{duet.host.trouble || 'Opening the room…'}</p>{/if}
      {/if}
      <Button variant="secondary" onclick={() => back(`/${game}`)}>Cancel</Button>
      <ConnectionLink onchange={() => { brokerChanged++; duet.host.rebroker(); }} />
    </div>
  </Screen>
{/if}

<style>
  .room { display: grid; gap: var(--s-3); justify-items: center; text-align: center; }
  .code-box { padding: var(--s-2); border-radius: var(--r-lg); background: white; }
  strong { color: var(--accent); font: 800 3.4rem/1 var(--font-display); letter-spacing: 0.14em; }
  p { margin: 0; }
</style>
