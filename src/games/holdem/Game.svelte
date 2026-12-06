<script lang="ts">
  // Texas Hold'em entry. Sub-routes: #/holdem (host or join), #/holdem/host,
  // #/holdem/join?code=ABCD, #/holdem/settings.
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
  brokerFromAddress(route.params);
</script>

<div class="game">
  {#if sub === 'host'}<Host />
  {:else if sub === 'join'}<Phone />
  {:else if sub === 'settings'}<HostSettings onback={() => back('/holdem/host')} />
  {:else}<StartRoom game="holdem" open={host.game ?? loadGame()} me={phone.me} rules={Rules}
    about="2 to 8 players on their own phones — the first player hosts and plays too, and extra screens can watch as spectators." />{/if}
</div>

<style>
  .game { --accent: var(--c-holdem); display: contents; }
</style>
