<script lang="ts">
  // Last Card entry. Sub-routes: #/eights (host or join), #/eights/host, #/eights/join?code=ABCD,
  // #/eights/settings (room rules).
  import { route, back } from '../../lib/router.svelte';
  import { brokerFromAddress } from '../../lib/room/broker';
  import StartRoom from '../../components/room/StartRoom.svelte';
  import Host from './Host.svelte';
  import Phone from './Phone.svelte';
  import HostSettings from './HostSettings.svelte';
  import { host } from './host.svelte';
  import { phone } from './player.svelte';
  import { loadGame } from './store';
  import Rules from './Rules.svelte';

  const sub = $derived(route.path.split('/')[2]);
  // Before any child screen opens a link, so host and phones use the broker the address names.
  brokerFromAddress(route.params);
</script>

<div class="game">
  {#if sub === 'host'}<Host />
  {:else if sub === 'join'}<Phone />
  {:else if sub === 'settings'}<HostSettings onback={() => back('/eights/host')} />
  {:else}
    <StartRoom
      game="eights"
      open={host.game ?? loadGame()}
      me={phone.me}
      rules={Rules}
      about="2 to 8 players on their own phones — match suit or rank, drop wild 8s, and empty your hand first. Extra screens can watch as spectators."
    />
  {/if}
</div>

<style>
  .game { --accent: var(--c-eights); display: contents; }
</style>
