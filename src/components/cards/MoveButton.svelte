<script lang="ts">
  import type { Snippet } from 'svelte';
  import { haptic } from '../../lib/haptics';
  import { lastRouteAt } from '../../lib/router.svelte';
  import { sfx } from '../../lib/sound';
  import { TAP_GUARD_MS, tapGuard } from '../../lib/tapGuard';

  // A move at a card table, as a chunky key that presses down: `go` (the main one, in the game's
  // colour, lit while it can be made), `quiet` (pass, fold) with an icon and, under its name, what
  // it does right now.
  let { kind = 'go', icon, sub = '', disabled = false, tip, guardMs, onclick, children }: {
    kind?: 'go' | 'quiet'; icon?: 'cards' | 'hand' | 'check' | 'chips' | 'ask'; sub?: string; disabled?: boolean; tip?: string; guardMs?: number; onclick: () => void; children: Snippet;
  } = $props();
  // Live turn controls mount in place with no dead-zone; only guard right after a route change (or when explicitly asked).
  // svelte-ignore state_referenced_locally
  const effectiveGuard = guardMs ?? Math.max(0, TAP_GUARD_MS - (performance.now() - lastRouteAt()));
  const ready = tapGuard(effectiveGuard);
  function click() {
    if (!ready()) return;
    sfx.tap();
    haptic.light();
    onclick();
  }
</script>

<button type="button" class="move {kind}" {disabled} data-tip={tip} data-no-hold={disabled ? undefined : ''} onclick={click}>
  {#if icon}
    <svg viewBox="0 0 32 32" aria-hidden="true">
      {#if icon === 'cards'}
        <rect x="5" y="8" width="13" height="18" rx="2.5" transform="rotate(-14 11 17)" opacity="0.55" /><rect x="13" y="6" width="13" height="18" rx="2.5" transform="rotate(10 19 15)" />
      {:else if icon === 'hand'}
        <path d="M9 17V9.5a2 2 0 0 1 4 0V7a2 2 0 0 1 4 0v1.5a2 2 0 0 1 4 0V11a2 2 0 0 1 4 0v8.5c0 5-3.2 8.5-8 8.5-3.6 0-5.6-1.6-7.4-4.6L6 18.4c-1.2-2 1.4-3.8 3-1.4z" />
      {:else if icon === 'check'}
        <path d="M6 17l7 7L26 9" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />
      {:else if icon === 'chips'}
        <ellipse cx="16" cy="23" rx="11" ry="4.6" opacity="0.5" /><ellipse cx="16" cy="17" rx="11" ry="4.6" opacity="0.75" /><ellipse cx="16" cy="11" rx="11" ry="4.6" />
      {:else}
        <path d="M6 6h20a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H16l-7 6v-6H6a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z" />
      {/if}
    </svg>
  {/if}
  <span class="txt"><b>{@render children()}</b>{#if sub}<small>{sub}</small>{/if}</span>
</button>

<style>
  .move {
    --face: var(--accent); --edge: color-mix(in srgb, var(--accent) 55%, black); --ink: var(--on-accent);
    position: relative; display: flex; align-items: center; justify-content: center; gap: 10px; width: 100%; min-width: 0; min-height: var(--tap-xl); padding: 6px 14px 10px;
    border: 0; border-radius: 20px; color: var(--ink); cursor: pointer; touch-action: manipulation;
    background: linear-gradient(180deg, color-mix(in srgb, var(--face) 82%, white), var(--face) 45%);
    box-shadow: inset 0 1.5px 0 rgb(255 255 255 / 0.35), 0 5px 0 var(--edge), 0 9px 18px rgb(0 0 0 / 0.3);
    margin-bottom: 5px; transition: transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out), filter var(--dur) ease, opacity var(--dur) ease;
  }
  .quiet { --face: var(--surface); --edge: color-mix(in srgb, var(--surface) 60%, black); --ink: var(--text); background: linear-gradient(180deg, color-mix(in srgb, var(--face) 90%, white), var(--face) 45%); box-shadow: inset 0 1.5px 0 rgb(255 255 255 / 0.12), 0 5px 0 var(--edge), 0 9px 18px rgb(0 0 0 / 0.2); }
  .move:active:not(:disabled) { transform: translateY(4px); box-shadow: inset 0 1.5px 0 rgb(255 255 255 / 0.2), 0 1px 0 var(--edge); }
  .move:disabled { cursor: not-allowed; transform: translateY(3px); box-shadow: 0 2px 0 var(--edge); filter: saturate(0.35); opacity: 0.55; }
  .go:not(:disabled)::after { content: ''; position: absolute; inset: -4px -4px -9px; border-radius: 24px; border: 2.5px solid var(--felt-turn); pointer-events: none; animation: lit 1.3s ease-in-out infinite alternate; }
  @keyframes lit { from { opacity: 0.25; } }
  svg { flex: none; width: 30px; height: 30px; fill: currentColor; }
  .quiet svg { width: 24px; height: 24px; opacity: 0.8; }
  .txt { min-width: 0; display: grid; text-align: left; line-height: 1.12; }
  b { font: 800 1.3rem/1.12 var(--font-display); letter-spacing: -0.01em; }
  .quiet b { font-size: 1.15rem; }
  small { font-size: 0.86rem; font-weight: 700; opacity: 0.88; overflow-wrap: anywhere; }
  @media (prefers-reduced-motion: reduce) { .go:not(:disabled)::after { animation: none; } }
</style>
