<script lang="ts" generics="T extends string | number">
  import { radioKeys } from '../lib/radioKeys';
  import { sfx } from '../lib/sound';
  import { haptic } from '../lib/haptics';

  // A row of mutually exclusive options; the chosen one is filled with the accent.
  // Optional `suggested` marks a learned frequent pick with a subtle dot when another option is active.
  let { value = $bindable(), options, label, onchange, suggested }: {
    value: T;
    /** `tip`: what choosing it does, shown on hover when its label does not say enough. */
    options: { value: T; label: string; tip?: string }[];
    label: string;
    onchange?: () => void;
    suggested?: T | null;
  } = $props();

  const tabStop = $derived(Math.max(0, options.findIndex(o => o.value === value)));

  function pick(v: T) {
    if (v === value) return;
    value = v;
    sfx.tick();
    haptic.light();
    onchange?.();
  }
</script>

<div class="seg" role="radiogroup" aria-label={label}>
  {#each options as o, i (o.value)}
    {@const sug = suggested != null && o.value === suggested && o.value !== value}
    <button type="button" role="radio" tabindex={i === tabStop ? 0 : -1} onkeydown={radioKeys} aria-checked={o.value === value} class:on={o.value === value} class:sug
      data-tip={sug ? (o.tip ? `${o.tip} (your usual)` : 'Your usual pick') : o.tip}
      onclick={() => pick(o.value)}>{o.label}{#if sug}<span class="dot" aria-hidden="true"></span>{/if}</button>
  {/each}
</div>

<style>
  .seg { display: flex; gap: 4px; padding: 4px; background: var(--bg-sunk); border-radius: var(--r-pill); border: 1.5px solid var(--line); }
  button {
    position: relative;
    flex: 1; min-height: var(--tap-sm); border: 0; border-radius: var(--r-pill); background: transparent; color: var(--text-dim);
    font-family: var(--font-display); font-weight: 700; font-size: 1.05rem;
    transition: background var(--dur) var(--ease-out), color var(--dur) ease, transform var(--dur-fast) var(--ease-out);
  }
  button:active { transform: scale(0.96); }
  .on { background: var(--accent); color: var(--on-accent); }
  .dot {
    position: absolute; top: 6px; right: 8px; width: 6px; height: 6px; border-radius: 50%;
    background: var(--accent); opacity: 0.9;
  }
</style>
