<script lang="ts">
  import type { Dir } from '../games/snake/state';

  // One player's four arrows in an arcade game (Jaywalkers, Snake). Pointer events per button, so two players can press at the same time.
  let { label, color, onpress, score, small, turned = false, out = false }: {
    label: string;
    color: string;
    onpress: (dir: Dir) => void;
    /** Sharing one device: the player's name and number, in the free corners beside the up arrow. */
    score?: string | number;
    /** A small word after the number ("/3"). */
    small?: string;
    /** Turned to face a player at the far end. Each arrow still points, and steers, the same way on the screen. */
    turned?: boolean;
    /** Crashed: the arrows fade. */
    out?: boolean;
  } = $props();
  const KEYS: { at: Dir; sign: string }[] = [{ at: 'up', sign: '▲' }, { at: 'left', sign: '◄' }, { at: 'down', sign: '▼' }, { at: 'right', sign: '►' }];
  const NAME: Record<Dir, string> = { up: 'Up', left: 'Left', down: 'Down', right: 'Right' };
  const OTHER: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };
  const dirOf = (at: Dir): Dir => (turned ? OTHER[at] : at);
  let held = $state<Dir | null>(null);

  function down(e: PointerEvent, at: Dir) {
    e.preventDefault();
    held = at;
    onpress(dirOf(at));
  }
</script>

<div class="pad" class:turned class:out role="group" aria-label={label} style:--duck={color}>
  {#if score !== undefined}<span class="who">{label}</span><b class="score">{score}{#if small}<small>{small}</small>{/if}</b>{/if}
  {#each KEYS as k (k.at)}
    <button type="button" class={k.at} class:held={held === k.at} aria-label="{label}: {NAME[dirOf(k.at)]}"
      onpointerdown={(e) => down(e, k.at)} onpointerup={() => (held = null)} onpointercancel={() => (held = null)} onpointerleave={() => (held = null)}
      onclick={(e) => { if (e.detail === 0) onpress(dirOf(k.at)); }}>{k.sign}</button>
  {/each}
</div>

<style>
  .pad { flex: 1; max-width: 270px; min-width: 0; display: grid; grid-template: repeat(2, 50px) / repeat(3, minmax(var(--tap-min), 1fr)); gap: 4px; touch-action: none; user-select: none; -webkit-user-select: none; }
  .turned { rotate: 180deg; }
  button {
    padding: 0; border: 1.5px solid color-mix(in srgb, var(--duck) 60%, var(--line-strong)); border-radius: var(--r-md); background: var(--surface);
    font-size: 1.1rem; line-height: 1; display: grid; place-items: center; touch-action: none; transition: transform 80ms var(--ease-out);
  }
  .out button { opacity: 0.45; }
  .up { grid-area: 1 / 2; }
  .left { grid-area: 2 / 1; }
  .down { grid-area: 2 / 2; }
  .right { grid-area: 2 / 3; }
  .held { transform: scale(0.94); background: color-mix(in srgb, var(--duck) 30%, var(--surface)); }
  .who, .score { align-self: center; min-width: 0; text-align: center; font-family: var(--font-display); }
  .who { grid-area: 1 / 1; font-size: 0.9rem; font-weight: 700; color: var(--duck); }
  .score { grid-area: 1 / 3; font-size: 1.4rem; font-variant-numeric: tabular-nums; }
  .score small { font-size: 0.8rem; color: var(--text-dim); }
</style>
