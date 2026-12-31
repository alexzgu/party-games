<script module lang="ts">
  import { TAP_GUARD_MS } from '../lib/tapGuard';

  /** Short bounce guard for buttons that appear in place on the same screen (not after a route change). */
  export const IN_PLACE_GUARD_MS = 120;

  /**
   * Computes the effective mount guard duration:
   * - Explicit `guardMs` is always honored as given.
   * - Right after a route transition, guards for the remainder of `TAP_GUARD_MS` (400 ms) so the
   *   tail of a double tap on the previous screen cannot press the next screen's button.
   * - On in-place mounts (same screen), uses `inPlaceMs` so newly shown controls feel responsive.
   */
  export function resolveGuardMs(guardMs: number | undefined, sinceRoute: number, inPlaceMs = IN_PLACE_GUARD_MS): number {
    if (guardMs !== undefined) return guardMs;
    const remaining = TAP_GUARD_MS - sinceRoute;
    return remaining > inPlaceMs ? remaining : inPlaceMs;
  }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import { sfx } from '../lib/sound';
  import { haptic } from '../lib/haptics';
  import { lastRouteAt } from '../lib/router.svelte';
  import { tapGuard } from '../lib/tapGuard';

  let {
    variant = 'primary',
    size = 'md',
    disabled = false,
    type = 'button',
    label,
    tip,
    guardMs,
    onclick,
    children,
    ...menu
  }: {
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
    size?: 'md' | 'lg' | 'sm';
    disabled?: boolean;
    type?: 'button' | 'submit';
    label?: string;
    /** What it does, shown on hover (components/Tooltip.svelte), when its words do not say it all. */
    tip?: string;
    /** Clicks this soon after the button appears are ignored: the second tap of a double
     *  tap must not press the next screen's button sitting in the same spot. */
    guardMs?: number;
    onclick?: (e: MouseEvent) => void;
    children: Snippet;
  } & Pick<HTMLButtonAttributes, 'id' | 'aria-haspopup' | 'aria-expanded' | 'aria-controls' | 'onkeydown'> = $props();

  // svelte-ignore state_referenced_locally
  const ready = tapGuard(resolveGuardMs(guardMs, performance.now() - lastRouteAt()));

  function click(e: MouseEvent) {
    if (!ready()) return;
    sfx.tap();
    haptic.light();
    onclick?.(e);
  }
</script>

<!-- `menu`: what a button opening a menu adds (components/MenuButton.svelte). -->
<button class="btn {variant} {size}" {type} {disabled} aria-label={label} data-tip={tip} onclick={click} {...menu}>
  {@render children()}
</button>

<style>
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: var(--s-2);
    min-height: var(--tap); padding: 0 var(--s-5);
    border-radius: var(--r-pill); border: 0;
    font-family: var(--font-display); font-weight: 700; font-size: 1.1rem; letter-spacing: -0.01em;
    transition: transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out), background var(--dur) ease, opacity var(--dur) ease;
    width: 100%;
  }
  .btn:active:not(:disabled) { transform: scale(0.97); }
  /* Filled buttons are keys (like the card tables', cards/MoveButton.svelte): a darker lip along the
     bottom, inside the button so nothing around it moves, that goes when it is pressed down. */
  .primary, .secondary, .danger { --lip: 4px; padding-bottom: 3px; box-shadow: inset 0 1.5px 0 var(--key-shine), inset 0 calc(-1 * var(--lip)) 0 var(--edge), var(--under, 0 0 #0000); }
  .sm:is(.primary, .secondary, .danger) { --lip: 3px; padding-bottom: 2px; }
  :is(.primary, .secondary, .danger):active:not(:disabled) { --lip: 1px; transform: translateY(2px) scale(0.985); }
  .btn:disabled { opacity: 0.4; cursor: not-allowed; }
  .lg { min-height: var(--tap-xl); font-size: 1.35rem; }
  .sm { min-height: 44px; font-size: 0.98rem; padding: 0 var(--s-4); width: auto; }
  .primary { --edge: var(--key-edge); background: linear-gradient(180deg, color-mix(in srgb, white var(--key-lift), var(--accent)), var(--accent) 50%); color: var(--on-accent); --under: 0 8px 24px color-mix(in srgb, var(--accent) calc(35% * var(--glow)), transparent); }
  .secondary { --edge: var(--key-edge-quiet); background: var(--surface); color: var(--text); }
  .ghost { background: transparent; color: var(--text-dim); }
  .danger { --edge: color-mix(in srgb, var(--c-bad) 45%, var(--surface)); background: color-mix(in srgb, var(--c-bad) 18%, var(--surface)); color: var(--on-danger); }
</style>
