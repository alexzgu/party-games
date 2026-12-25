<script lang="ts">
  // Jaywalkers. #/cross: on this phone, alone or two at once; #/cross/open and #/cross/join?code=:
  // two players, a phone each (Two.svelte, which loads with the room link only when it is wanted).
  import { route } from '../../lib/router.svelte';
  import Play from './Play.svelte';

  const sub = $derived(route.path.split('/')[2]);
</script>

{#if sub === 'open' || sub === 'join'}
  {#key sub}{#await import('./Two.svelte') then two}<two.default joining={sub === 'join'} />{/await}{/key}
{:else}<Play />{/if}
