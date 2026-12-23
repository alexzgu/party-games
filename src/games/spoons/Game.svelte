<script lang="ts">
  // Spoons entry. Sub-routes: #/spoons (host or join), #/spoons/host,
  // #/spoons/join?code=ABCD, #/spoons/settings.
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
  {:else if sub === 'settings'}<HostSettings onback={() => back('/spoons/host')} />
  {:else}<StartRoom game="spoons" open={host.game ?? loadGame()} me={phone.me} rules={Rules}
    about="3 to 8 players on their own phones, host included. Pass cards clockwise on the beat, hit four of a kind, and race to grab a spoon." />{/if}
</div>

<style>
  .game { --accent: var(--c-spoons); display: contents; }
</style>
