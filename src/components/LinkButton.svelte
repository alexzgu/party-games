<script lang="ts">
  import type { Snippet } from 'svelte';

  // A small underlined word inside a quiet line ("Top 60", "Keep all", "Top up"): no height of its
  // own; a clear area at least 44 × 44 px around it takes the taps (as WizardNote's "Got it").
  let { onclick, tip, pressed, disabled = false, children }: {
    onclick: () => void;
    tip?: string;
    /** For a pair that shows which one holds. */
    pressed?: boolean;
    disabled?: boolean;
    children: Snippet;
  } = $props();
</script>

<button type="button" class="link" class:on={pressed} data-tip={tip} aria-pressed={pressed} {disabled} {onclick}>{@render children()}</button>

<style>
  .link {
    position: relative; padding: 0 var(--s-1); border: 0; background: none; color: var(--text-dim);
    font: inherit; font-weight: 600; text-decoration: underline; text-underline-offset: 2px; white-space: nowrap;
  }
  .link.on { color: var(--accent); text-decoration: none; }
  .link:disabled { opacity: 0.4; }
  .link::after { content: ''; position: absolute; inset: min(0px, (100% - 44px) / 2) min(0px, (100% - 44px) / 2); }
</style>
