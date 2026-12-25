<script lang="ts">
  // Snake: alone (Solo.svelte) or two on one phone (Duo.svelte). The way to play is chosen before a
  // game and remembered.
  import Duo from './Duo.svelte';
  import Solo from './Solo.svelte';
  import { loadMode, saveMode, type Mode } from './store';

  let mode = $state<Mode>(loadMode());
  function onmode(m: Mode) {
    mode = m;
    saveMode(m);
  }
</script>

{#if mode === 'solo'}<Solo {onmode} />{:else}<Duo {mode} {onmode} />{/if}
