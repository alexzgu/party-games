<script lang="ts">
  // Fizzwick, on every page (App.svelte): his bubble, which can be dragged anywhere and stays
  // where it is put, the panel it opens, and "What's this?". With him in the top bar
  // (FizzButton) or off there is no bubble; the rest works the same.
  import Floating from '../Floating.svelte';
  import FizzPanel from './FizzPanel.svelte';
  import FizzPoint from './FizzPoint.svelte';
  import type { Point } from '../../lib/drag';
  import { awayFrom, fizz } from '../../lib/fizz/fizz.svelte';
  import { route } from '../../lib/router.svelte';
  import { settings } from '../../lib/settings.svelte';
  import { load, save } from '../../lib/storage';

  const KEY = 'fizz:at';
  const kept = load<Point | null>(KEY, null);
  let pos = $state<Point | null>(typeof kept?.x === 'number' && typeof kept.y === 'number' ? kept : null);
  const floats = $derived(settings.fizzwick === 'bubble' && !fizz.open && !fizz.pointing && !fizz.live && !awayFrom(route.path));
</script>

{#if floats}
  <div class="over">
    <Floating bind:pos={() => pos, (p) => { pos = p; save(KEY, p); }} label="Fizzwick, drag him anywhere">
      <button type="button" class="face pop-in" aria-label="Fizzwick" aria-haspopup="dialog" onclick={() => (fizz.open = true)}>🧙</button>
    </Floating>
  </div>
{/if}
{#if fizz.pointing}<FizzPoint />{:else if fizz.open}<FizzPanel />{/if}

<style>
  /* Over popups too, so he can explain what is in them. */
  .over { display: contents; --z-float: var(--z-fizz); }
  .face {
    width: 52px; height: 52px; padding: 0; border: 0; border-radius: 50%; display: grid; place-items: center; font-size: 1.8rem; line-height: 1; cursor: inherit;
    background: radial-gradient(circle at 50% 30%, color-mix(in srgb, var(--accent) 42%, var(--surface-solid, var(--bg-raised))), var(--bg-raised));
    box-shadow: 0 0 0 1.5px color-mix(in srgb, var(--accent) 45%, transparent), var(--shadow);
    transition: opacity var(--dur) ease, transform var(--dur-fast) var(--ease-out);
  }
  /* Left alone for a while he fades a little, so what is under him can be read. */
  .face:not(:hover, :focus-visible, :active) { opacity: 0.62; transition-delay: 3s, 0s; }
  .face:active { transform: scale(0.92); }
</style>
