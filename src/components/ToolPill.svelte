<script lang="ts">
  import type { Snippet } from 'svelte';

  // A small pill beside a list's title ("🧙 Fix", "🔍 Fact-check"): drawn 32 px tall, tapped through
  // a clear area 44 px tall.
  let { onclick, tip, children }: { onclick: () => void; tip?: string; children: Snippet } = $props();
</script>

<button type="button" data-tip={tip} {onclick}>{@render children()}</button>

<style>
  button {
    position: relative; flex: none; min-height: 32px; padding: 0 var(--s-3); border-radius: var(--r-pill); white-space: nowrap;
    border: 1.5px solid var(--line-strong); background: var(--surface); color: var(--text);
    font-family: var(--font-display); font-weight: 700; font-size: 0.86rem; letter-spacing: 0; text-transform: none;
  }
  button:active { background: var(--overlay-strong); }
  button::after { content: ''; position: absolute; inset: min(0px, (100% - 44px) / 2) -1.5px; }
</style>
