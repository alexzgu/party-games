<script lang="ts">
  import type { Component, Snippet } from 'svelte';
  import type { GameId } from '../app.config';
  import Popup from './Popup.svelte';
  import { route } from '../lib/router.svelte';
  import { gameFromRoute, loadHowToTab, saveHowToTab, type HowToTab } from '../lib/howToPref';
  import { cachedVisualGuide, hasVisualGuide, loadVisualGuide } from './guide/guides';
  import { sfx } from '../lib/sound';
  import { haptic } from '../lib/haptics';

  // The "?" button for a screen header (Screen's `trailing` slot): opens the rules in a popup.
  // Games with a visual guide get a remembered "Quick look | Full rules" switch automatically.
  let { title = 'How to play', game, children }: { title?: string; game?: GameId; children: Snippet } = $props();
  let open = $state(false);
  let tab = $state<HowToTab>(loadHowToTab());
  let Guide = $state.raw<Component | null>(null);
  let failed = $state(false);

  const gameId = $derived(game ?? gameFromRoute(route.path));
  const hasVisual = $derived(hasVisualGuide(gameId));

  function openPopup() {
    tab = loadHowToTab();
    open = true;
  }

  function pickTab(next: HowToTab) {
    if (next === tab) return;
    tab = next;
    saveHowToTab(next);
    sfx.tick();
    haptic.light();
  }

  $effect(() => {
    if (!open || !hasVisual || !gameId || tab !== 'visual') return;
    const hit = cachedVisualGuide(gameId);
    if (hit) {
      Guide = hit;
      failed = false;
      return;
    }
    let cancelled = false;
    Guide = null;
    failed = false;
    void loadVisualGuide(gameId).then(
      (comp) => {
        if (cancelled) return;
        if (comp) Guide = comp;
        else failed = true;
      },
      () => {
        if (!cancelled) failed = true;
      },
    );
    return () => {
      cancelled = true;
    };
  });
</script>

<button type="button" class="q" aria-label={title} onclick={openPopup}>?</button>
{#if open}
  <Popup {title} onclose={() => (open = false)}>
    {#if hasVisual}
      <div class="tabs" role="tablist" aria-label="How to play view">
        <button
          type="button"
          class="tab"
          class:on={tab === 'visual'}
          role="tab"
          aria-selected={tab === 'visual'}
          onclick={() => pickTab('visual')}
        >
          <span aria-hidden="true">✨</span> Quick look
        </button>
        <button
          type="button"
          class="tab"
          class:on={tab === 'text'}
          role="tab"
          aria-selected={tab === 'text'}
          onclick={() => pickTab('text')}
        >
          <span aria-hidden="true">📖</span> Full rules
        </button>
      </div>
    {/if}

    {#if hasVisual && tab === 'visual' && !failed}
      <div class="panel" role="tabpanel">
        {#if Guide}
          <Guide />
        {:else}
          <div class="loading" aria-label="Loading visual guide">
            <span class="skel"></span>
            <span class="skel"></span>
            <span class="skel"></span>
          </div>
        {/if}
      </div>
    {:else}
      <div class="rules" role={hasVisual ? 'tabpanel' : undefined}>{@render children()}</div>
    {/if}
  </Popup>
{/if}

<style>
  .q {
    width: 44px; height: 44px; border: 0; border-radius: 50%; display: grid; place-items: center;
    font-weight: 800; font-size: 1.25rem; color: var(--accent); background: var(--overlay);
  }
  .tabs {
    display: flex; gap: 4px; padding: 4px; margin-bottom: var(--s-3);
    background: var(--bg-sunk); border-radius: var(--r-pill); border: 1.5px solid var(--line);
  }
  .tab {
    flex: 1; min-height: var(--tap-min); padding: 0 var(--s-3);
    border: 0; border-radius: var(--r-pill);
    background: transparent; color: var(--text-dim);
    font-family: var(--font-display); font-weight: 700; font-size: 0.92rem;
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    transition: background var(--dur) var(--ease-out), color var(--dur) ease, transform var(--dur-fast) var(--ease-out);
  }
  .tab:active { transform: scale(0.97); }
  .tab.on { background: var(--accent); color: var(--on-accent); }
  .loading { display: flex; flex-direction: column; gap: var(--s-3); }
  .skel {
    display: block; height: 112px; border-radius: var(--r-md);
    background: var(--bg-sunk); border: 1.5px solid var(--line);
    animation: skelPulse 1.4s ease-in-out infinite;
  }
  .rules :global(ol), .rules :global(ul) { padding-left: 1.2em; display: flex; flex-direction: column; gap: var(--s-2); }
  .rules :global(p) { margin: 0 0 var(--s-3); }
  .rules :global(b) { color: var(--accent); }
  @keyframes skelPulse {
    0%, 100% { opacity: 0.55; }
    50% { opacity: 0.9; }
  }
  @media (prefers-reduced-motion: reduce) {
    .skel { animation: none; opacity: 0.7; }
  }
</style>
