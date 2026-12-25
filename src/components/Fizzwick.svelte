<script lang="ts">
  import type { Snippet } from 'svelte';

  // Fizzwick saying something: his face and a speech bubble, wherever the wizard asks, works or
  // answers. `busy`: he sways and sparks fly while he writes.
  let { busy = false, children }: { busy?: boolean; children: Snippet } = $props();
</script>

<div class="fizz" class:busy>
  <span class="face" aria-hidden="true">🧙{#if busy}<i>✨</i><i>✨</i><i>✨</i>{/if}</span>
  <div class="bubble">{@render children()}</div>
</div>

<style>
  .fizz { display: flex; align-items: center; gap: var(--s-3); min-width: 0; }
  .face {
    position: relative; flex: none; width: 52px; height: 52px; display: grid; place-items: center; border-radius: 50%; font-size: 1.9rem; line-height: 1;
    background: radial-gradient(circle at 50% 30%, color-mix(in srgb, var(--accent) 42%, var(--surface)), var(--surface));
    box-shadow: 0 0 0 1.5px color-mix(in srgb, var(--accent) 45%, transparent);
  }
  .bubble {
    position: relative; flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; padding: var(--s-3) var(--s-4);
    border-radius: var(--r-md); background: var(--surface-hi); font-weight: 600; line-height: 1.3;
  }
  .bubble::before {
    content: ''; position: absolute; left: -6px; top: 50%; width: 14px; height: 14px; margin-top: -7px; border-radius: 0 0 0 3px;
    background: inherit; transform: rotate(45deg);
  }
  .busy .face { animation: sway 1.6s ease-in-out infinite; }
  @keyframes sway { 0%, 100% { transform: rotate(-7deg); } 50% { transform: rotate(7deg) translateY(-3px); } }
  i { position: absolute; font-style: normal; font-size: 0.85rem; opacity: 0; animation: spark 1.8s ease-out infinite; }
  i:nth-of-type(1) { left: -4px; top: 2px; }
  i:nth-of-type(2) { right: -4px; top: 8px; animation-delay: 0.6s; }
  i:nth-of-type(3) { right: 8px; top: -4px; animation-delay: 1.2s; }
  @keyframes spark { 0% { opacity: 0; transform: translateY(6px) scale(0.4); } 35% { opacity: 1; } 100% { opacity: 0; transform: translateY(-16px) scale(1.1); } }
  @media (prefers-reduced-motion: reduce) {
    .busy .face, i { animation: none; }
    i { opacity: 0.9; }
  }
</style>
