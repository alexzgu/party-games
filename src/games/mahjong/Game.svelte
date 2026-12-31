<script lang="ts">
  // Hong Kong Mahjong entry. Sub-routes: #/mahjong (host or join), #/mahjong/host, #/mahjong/join?code=ABCD, #/mahjong/settings.
  import { brokerFromAddress } from '../../lib/room/broker';
  import { back, route } from '../../lib/router.svelte';
  import Host from './Host.svelte';
  import HostSettings from './HostSettings.svelte';
  import Phone from './Phone.svelte';
  import Start from './Start.svelte';

  const sub = $derived(route.path.split('/')[2]);
  // Set broker before any child screen opens a link.
  brokerFromAddress(route.params);
</script>

<div class="game">
  {#if sub === 'host'}
    <Host />
  {:else if sub === 'join'}
    <Phone />
  {:else if sub === 'settings'}
    <HostSettings onback={() => back('/mahjong/host')} />
  {:else}
    <Start />
  {/if}
</div>

<style>
  .game { --accent: var(--c-mahjong); display: contents; }
</style>
