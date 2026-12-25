<script lang="ts">
  import { builtinItems } from '../../lib/pictures/builtin';
  import { picture } from './player.svelte';
  import RevealCanvas from './RevealCanvas.svelte';
  import type { PhoneView } from './view';

  // The round's picture on a player's own screen, as far as it has cleared. Each stage fades in over the last.
  let { v, demo = false }: { v: PhoneView; demo?: boolean } = $props();
  const shown = $derived(picture.now?.round === v.round ? picture.now : null);
  const label = $derived(v.phase === 'roundEnd' ? v.answer ?? 'The picture' : 'Hidden picture');
</script>

{#if demo}
  <RevealCanvas picture={builtinItems(['landmarks'])[0]?.ref} style="tiles" stage={v.phase === 'reveal' ? v.stage : 4} seed={7} {label} />
{:else if shown}
  <div class="frame">
    {#key shown.src}<img src={shown.src} alt={label} />{/key}
  </div>
{:else if v.onHost}
  <p class="frame note" role="status">This one’s on the host’s device. Everyone gather round!</p>
{:else}
  <p class="frame note" role="status">Loading picture…</p>
{/if}

<style>
  .frame {
    width: 100%; max-height: 46dvh; aspect-ratio: 4 / 3; margin: 0 auto; border-radius: var(--r-lg); overflow: hidden;
    background: var(--bg-sunk); border: 2px solid var(--line-strong); box-shadow: var(--shadow);
  }
  img { display: block; width: 100%; height: 100%; object-fit: contain; animation: clear 0.35s ease; }
  .note { display: grid; place-items: center; padding: var(--s-4); text-align: center; color: var(--text-dim); font-weight: 600; }
  @keyframes clear { from { opacity: 0.35; } }
  @media (prefers-reduced-motion: reduce) { img { animation: none; } }
</style>
