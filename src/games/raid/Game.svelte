<script lang="ts">
  // Raid Night entry. Sub-routes: #/raid (host or join), #/raid/host, #/raid/join?code=ABCD, #/raid/settings.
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
    <HostSettings onback={() => back('/raid/host')} />
  {:else}
    <Start />
  {/if}
</div>

<style>
  .game { --accent: var(--c-raid); display: contents; }
</style>
