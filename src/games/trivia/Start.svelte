<script lang="ts">
  import { gameAbout, gameName } from '../../app.config';
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import RoomBanner from '../../components/room/RoomBanner.svelte';
  import ConnectionLink from '../../components/room/ConnectionLink.svelte';
  import { back, go } from '../../lib/router.svelte';
  import { isSpectatorJoin } from '../../lib/room/roles';
  import { unlockAudio } from '../../lib/sound';
  import { host } from './host.svelte';
  import { phone } from './player.svelte';
  import { loadGame } from './store';
  import Rules from './Rules.svelte';

  // A room this screen is still hosting (stepped away, or reloaded): Return goes back to it.
  const openRoom = $derived(host.game ?? loadGame());
  const rejoin = $derived(phone.me?.code && phone.me.joined ? phone.me : null);
  const rejoinAs = $derived(rejoin && (isSpectatorJoin(rejoin.name) ? 'as a spectator' : `as ${rejoin.name}`));
  function hostHere() {
    unlockAudio();
    go('/trivia/host');
  }
</script>

<Screen title={gameName('trivia')} about={gameAbout('trivia')} onback={() => back('/games')} backLabel="Games">
  {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
  <div class="start">
    {#if openRoom}
      <RoomBanner title="Room {openRoom.code} is open" detail="{openRoom.phase === 'lobby' ? 'In the lobby' : 'Game in progress'} on this device" action="Return" label="Return to room {openRoom.code}" onclick={hostHere} tip="Goes back to the room open on this device" />
    {:else if rejoin}
      <RoomBanner title="You're in room {rejoin.code}" detail={rejoinAs ?? ''} action="Rejoin" label="Rejoin room {rejoin.code} {rejoinAs}" onclick={() => go(`/trivia/join?code=${rejoin.code}`)} tip="Takes you back into that room" />
    {/if}
    <Button size="lg" onclick={hostHere} tip={openRoom ? 'Goes back to the room open on this device' : 'Opens a room here and shows its code for phones to join'}>{openRoom ? `Room ${openRoom.code}` : 'Host'}</Button>
    <Button size="lg" variant="secondary" onclick={() => go('/trivia/join')} tip="Type in a room code to play on this device">Join</Button>
    {#if !openRoom}<Button size="lg" variant="secondary" onclick={() => go('/trivia/settings')} tip="Pick, make or import question packs, and set the room's rules">Packs</Button>{/if}
    <p class="muted">2–12 players. The host plays too. Hosting on a TV? Choose Display only in the lobby.</p>
    <Button size="lg" variant="secondary" onclick={() => { unlockAudio(); go('/trivia/solo'); }} tip="Ten questions on this phone alone, no room">Solo</Button>
    <p class="muted">Or play ten questions on your own and try to beat your best score.</p>
    <ConnectionLink />
  </div>
</Screen>

<style>
  .start { display: grid; gap: var(--s-3); }
</style>
