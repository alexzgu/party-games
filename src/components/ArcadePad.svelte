<script lang="ts">
  import type { Dir } from '../games/snake/state';

  // One player's four arrows in an arcade game (Jaywalkers, Snake for two). Pointer events per button, so two players can press at the same time.
  let { label, color, onpress }: { label: string; color: string; onpress: (dir: Dir) => void } = $props();
  const KEYS: { dir: Dir; sign: string; name: string }[] = [
    { dir: 'up', sign: '▲', name: 'Up' }, { dir: 'left', sign: '◄', name: 'Left' }, { dir: 'down', sign: '▼', name: 'Down' }, { dir: 'right', sign: '►', name: 'Right' },
  ];
  let held = $state<Dir | null>(null);

  function down(e: PointerEvent, dir: Dir) {
    e.preventDefault();
    held = dir;
    onpress(dir);
  }
</script>

<div class="pad" role="group" aria-label={label} style:--duck={color}>
  {#each KEYS as k (k.dir)}
    <button type="button" class={k.dir} class:held={held === k.dir} aria-label="{label}: {k.name}"
      onpointerdown={(e) => down(e, k.dir)} onpointerup={() => (held = null)} onpointercancel={() => (held = null)} onpointerleave={() => (held = null)}
      onclick={(e) => { if (e.detail === 0) onpress(k.dir); }}>{k.sign}</button>
  {/each}
</div>

<style>
  .pad { flex: 1; max-width: 270px; min-width: 0; display: grid; grid-template: repeat(2, 50px) / repeat(3, minmax(var(--tap-min), 1fr)); gap: 4px; touch-action: none; }
  button {
    padding: 0; border: 1.5px solid color-mix(in srgb, var(--duck) 60%, var(--line-strong)); border-radius: var(--r-md); background: var(--surface);
    font-size: 1.1rem; line-height: 1; display: grid; place-items: center; touch-action: none; transition: transform 80ms var(--ease-out);
  }
  .up { grid-area: 1 / 2; }
  .left { grid-area: 2 / 1; }
  .down { grid-area: 2 / 2; }
  .right { grid-area: 2 / 3; }
  .held { transform: scale(0.94); background: color-mix(in srgb, var(--duck) 30%, var(--surface)); }
</style>
