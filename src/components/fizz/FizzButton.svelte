<script lang="ts">
  import { settings } from '../../lib/settings.svelte';
  import { awayFrom, fizz } from '../../lib/fizz/fizz.svelte';
  import { route } from '../../lib/router.svelte';

  // Fizzwick's place in a top bar, when the player keeps him there (Settings, Wizard).
</script>

{#if settings.fizzwick === 'header' && !fizz.live && !awayFrom(route.path)}
  <button type="button" class="fizz-top" aria-label="Fizzwick" aria-haspopup="dialog" data-tip="Ask Fizzwick to do or explain something" onclick={() => (fizz.open = true)}>🧙</button>
{/if}

<style>
  .fizz-top { flex: none; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; display: grid; place-items: center; font-size: 1.35rem; line-height: 1; background: var(--overlay); }
</style>
