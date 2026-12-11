<script lang="ts">
  import Screen from '../components/Screen.svelte';
  import Button from '../components/Button.svelte';
  import { bigStore } from '../lib/bigStore';
  import { go } from '../lib/router.svelte';
  import { isChunkError } from '../lib/update';

  // Last line of defence: a game that throws shows this instead of a blank page.
  let { game, error, reset }: { game: string; error: unknown; reset: () => void } = $props();
  const stale = $derived(isChunkError(error));

  async function startFresh() {
    try {
      if (game === 'brawl') (await import('../games/brawl/host.svelte')).host.close();
      if (game === 'sketch') (await import('../games/sketch/host.svelte')).host.close();
    } catch { /* a stale chunk must not prevent clearing saved progress */ }
    await bigStore.clearPrefix(game + ':');
    go('/' + game, true);
    reset();
  }
</script>

<Screen title={stale ? 'App updated' : 'Oops'} onback={() => { go('/', true); reset(); }}>
  {#if stale}
    <h2>A newer version is ready</h2>
    <p class="muted">The app updated in the background while this page was open. Reload once to finish switching to the new version — nothing is lost.</p>
  {:else}
    <h2>That didn't work</h2>
    <p class="muted">Something in this game broke. Resetting it usually fixes it: that clears this game's saved progress and settings, but keeps your own packs.</p>
  {/if}
  <details>
    <summary class="faint">Details</summary>
    <pre>{String((error as Error)?.message ?? error)}</pre>
  </details>
  {#snippet actions()}
    {#if stale}
      <Button size="lg" onclick={() => location.reload()}>Reload app</Button>
    {:else}
      <Button size="lg" onclick={startFresh} tip="Clears this game's saved progress and settings; your packs stay">Reset game</Button>
    {/if}
    <Button variant="ghost" onclick={() => { go('/', true); reset(); }}>Home</Button>
  {/snippet}
</Screen>

<style>
  pre { white-space: pre-wrap; font-size: 0.85rem; color: var(--text-faint); }
</style>
