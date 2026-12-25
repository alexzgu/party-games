<script lang="ts">
  import Button from '../Button.svelte';

  // Over a paused table. Whoever may resume does it here, also with the host buttons folded away.
  let { onresume }: { onresume?: () => void } = $props();
</script>

<div class="paused" role="status"><div>
  <h2>Paused</h2>
  {#if onresume}<Button size="lg" onclick={onresume}>Resume</Button>{:else}<p>Waiting for the host to resume.</p>{/if}
</div></div>

<style>
  .paused { position: fixed; inset: 0; z-index: var(--z-overlay); display: grid; place-items: center; background: color-mix(in srgb, var(--bg) 85%, transparent); padding: max(var(--s-4), var(--safe-top)) max(var(--s-4), var(--safe-right)) max(var(--s-4), var(--safe-bottom)) max(var(--s-4), var(--safe-left)); }
  .paused > div { display: grid; gap: var(--s-3); text-align: center; padding: var(--s-5); background: var(--surface); border-radius: var(--r-lg); }
</style>
