<script lang="ts">
  import Face from '../Face.svelte';
  import Button from '../Button.svelte';

  // In the lobby of the device that opened the room: whether it plays or watches, and the switch.
  let { name, full, onplay, onwatch }: {
    /** Who plays here; none: this device watches. */
    name?: string; full: boolean;
    /** Takes a seat; why not, if refused. */
    onplay: () => string | null; onwatch: () => void;
  } = $props();
  let why = $state('');
</script>

<div class="self">
  {#if name}
    <span>You’re playing as <b><Face {name} />{name}</b></span>
    <Button size="sm" variant="ghost" onclick={() => { why = ''; onwatch(); }} tip="Gives up your seat. This device shows the game, and the next player gets the host’s buttons too">Just watch</Button>
  {:else}
    <span>👀 You’re watching on this device</span>
    <Button size="sm" variant="secondary" disabled={full} onclick={() => (why = onplay() ?? '')} tip="Takes a seat on this device">Play</Button>
  {/if}
</div>
{#if why}<p class="why" role="alert">{why}</p>{/if}

<style>
  .self { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); padding: var(--s-2) var(--s-4); border-radius: var(--r-md); background: var(--bg-sunk); color: var(--text-dim); }
  .self span { min-width: 0; overflow-wrap: anywhere; }
  b { color: var(--accent); }
  .why { color: var(--bad-ink); }
</style>
