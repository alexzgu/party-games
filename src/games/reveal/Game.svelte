<script lang="ts">
  // Picture Reveal entry. Sub-routes:
  // #/reveal (One phone vs Own phones + Photo Albums), #/reveal/play (One-Phone shout mode),
  // #/reveal/albums (local-only photo albums), #/reveal/host, #/reveal/join?code=ABCD,
  // #/reveal/settings.
  import { gameAbout, gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import ConnectionLink from '../../components/room/ConnectionLink.svelte';
  import RoomBanner from '../../components/room/RoomBanner.svelte';
  import Screen from '../../components/Screen.svelte';
  import { brokerFromAddress } from '../../lib/room/broker';
  import { back, go, route } from '../../lib/router.svelte';
  import { unlockAudio } from '../../lib/sound';
  import AlbumManager from './AlbumManager.svelte';
  import Host from './Host.svelte';
  import { host } from './host.svelte';
  import HostSettings from './HostSettings.svelte';
  import OnePhone from './OnePhone.svelte';
  import Phone from './Phone.svelte';
  import { phone } from './player.svelte';
  import Rules from './Rules.svelte';
  import { loadGame } from './store';

  const sub = $derived(route.path.split('/')[2]);
  brokerFromAddress(route.params);

  const openRoom = $derived(host.game ?? loadGame());
  const rejoin = $derived(phone.me?.code && phone.me.joined ? phone.me : null);

  function hostHere() {
    unlockAudio();
    go('/reveal/host');
  }
</script>

<div class="game">
  {#if sub === 'host'}
    <Host />
  {:else if sub === 'join'}
    <Phone />
  {:else if sub === 'play'}
    <OnePhone />
  {:else if sub === 'albums'}
    <AlbumManager onback={() => back('/reveal')} />
  {:else if sub === 'settings'}
    <HostSettings onback={() => back('/reveal/host')} onalbums={() => go('/reveal/albums')} />
  {:else}
    <Screen title={gameName('reveal')} about={gameAbout('reveal')} onback={() => back('/games')} backLabel="Games">
      {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
      <div class="start">
        {#if openRoom}
          <RoomBanner
            title="Room {openRoom.code} is open"
            detail="{openRoom.phase === 'lobby' ? 'In the lobby' : 'Game in progress'} on this device"
            action="Return"
            label="Return to room {openRoom.code}"
            onclick={hostHere}
            tip="Goes back to the room open on this device"
          />
        {:else if rejoin}
          <RoomBanner
            title="You're in room {rejoin.code}"
            detail="as {rejoin.name}"
            action="Rejoin"
            label="Rejoin room {rejoin.code} as {rejoin.name}"
            onclick={() => go(`/reveal/join?code=${rejoin.code}`)}
            tip="Takes you back into that room under your name"
          />
        {/if}

        <Button size="lg" onclick={() => { unlockAudio(); go('/reveal/play'); }} tip="Hold up one screen and reveal pictures step by step while everyone shouts guesses">
          One phone
        </Button>
        <p class="muted">Play right away on one screen — tap Sharpen as the room shouts guesses.</p>

        <Button size="lg" variant="secondary" onclick={hostHere} tip={openRoom ? 'Goes back to the room open on this device' : 'Opens a room here and shows its code for phones to join'}>
          {openRoom ? `Room ${openRoom.code}` : 'Host'}
        </Button>
        <Button size="lg" variant="secondary" onclick={() => go('/reveal/join')} tip="Type in a room code to play on this device">
          Join
        </Button>
        <p class="muted">Or show the picture on a shared screen. Join by phone or guess on the host screen (2–10 players).</p>

        <Button variant="ghost" onclick={() => go('/reveal/albums')} tip="Add your own photos on this device (never uploaded or sent to other phones)">
          🖼️ Photo Albums
        </Button>

        <ConnectionLink />
      </div>
    </Screen>
  {/if}
</div>

<style>
  .game { --accent: var(--c-reveal); display: contents; }
  .start { display: grid; gap: var(--s-3); }
</style>
