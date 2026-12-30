<script lang="ts">
  // Who's That?: #/who plays solo vs Bot or 2P Pass-and-Play on one phone;
  // #/who/open and #/who/join lazily load Two.svelte (with DuetRoom/PeerJS) only when needed.
  import { route } from '../../lib/router.svelte';
  import Play from './Play.svelte';

  const sub = $derived(route.path.split('/')[2]);
</script>

{#if sub === 'open' || sub === 'join'}
  {#key sub}{#await import('./Two.svelte') then two}<two.default joining={sub === 'join'} />{/await}{/key}
{:else}
  <Play />
{/if}
