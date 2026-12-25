<script lang="ts">
  // Snake: alone (Solo.svelte) or two on one phone (Duo.svelte). The way to play is chosen before a
  // game and remembered. #/snake/open and #/snake/join?code=: two players, a phone each (Two.svelte,
  // which loads with the room link only when it is wanted).
  import { route } from '../../lib/router.svelte';
  import Duo from './Duo.svelte';
  import Solo from './Solo.svelte';
  import { loadMode, saveMode, type Mode } from './store';

  const sub = $derived(route.path.split('/')[2]);
  let mode = $state<Mode>(loadMode());
  function onmode(m: Mode) {
    mode = m;
    saveMode(m);
  }
</script>

{#if sub === 'open' || sub === 'join'}
  {#key sub}{#await import('./Two.svelte') then two}<two.default joining={sub === 'join'} />{/await}{/key}
{:else if mode === 'solo'}<Solo {onmode} />
{:else}<Duo {mode} {onmode} />{/if}
