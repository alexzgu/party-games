<script lang="ts">
  import { getContext, type Component, type Snippet } from 'svelte';
  import type { GameId } from '../app.config';
  import FizzButton from './fizz/FizzButton.svelte';
  import Popup from './Popup.svelte';
  import { route } from '../lib/router.svelte';
  import { gameFromRoute, loadHowToTab, saveHowToTab, type HowToTab } from '../lib/howToPref';
  import { cachedVisualGuide, hasVisualGuide, loadVisualGuide } from './guide/guides';
  import { sfx } from '../lib/sound';
  import { haptic } from '../lib/haptics';

  // The "?" button for a screen header (Screen's `trailing` slot): opens the rules in a popup.
  // Games with a visual guide get a remembered "Quick look | Full rules" switch automatically.
  let { title = 'How to play', game, children }: { title?: string; game?: GameId; children: Snippet } = $props();
  /** In a game's own top bar, Fizzwick's place is beside the "?"; a Screen has one of its own. */
  const bare = !getContext('in-screen');
  let open = $state(false);
  let tab = $state<HowToTab>(loadHowToTab());
  let Guide = $state.raw<Component | null>(null);
  let failed = $state(false);
  let visualTab = $state<HTMLButtonElement>();
  let textTab = $state<HTMLButtonElement>();
  const id = $props.id();

  const gameId = $derived(game ?? gameFromRoute(route.path));
  const hasVisual = $derived(hasVisualGuide(gameId));

  function openPopup() {
    failed = false;
    tab = loadHowToTab();
    open = true;
  }

  function pickTab(next: HowToTab) {
    if (next === tab) return;
    failed = false;
    tab = next;
    saveHowToTab(next);
    sfx.tick();
    haptic.light();
  }

  function moveTab(e: KeyboardEvent, next: HowToTab) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    pickTab(next);
    (next === 'visual' ? visualTab : textTab)?.focus();
  }

  function showFallback() {
    failed = true;
    tab = 'text';
    if (document.activeElement === visualTab) textTab?.focus();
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
    void loadVisualGuide(gameId).then(
      (comp) => {
        if (cancelled) return;
        if (comp) Guide = comp;
        else showFallback();
      },
      () => {
        if (!cancelled) showFallback();
      },
    );
    return () => {
      cancelled = true;
    };
  });
</script>

{#if bare}<FizzButton />{/if}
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
          id={`${id}-visual`}
          aria-controls={`${id}-panel`}
          aria-selected={tab === 'visual'}
          tabindex={tab === 'visual' ? 0 : -1}
          bind:this={visualTab}
          onkeydown={(e) => moveTab(e, 'text')}
          onclick={() => pickTab('visual')}
        >
          <span aria-hidden="true">✨</span> Quick look
        </button>
        <button
          type="button"
          class="tab"
          class:on={tab === 'text'}
          role="tab"
          id={`${id}-text`}
          aria-controls={`${id}-panel`}
          aria-selected={tab === 'text'}
          tabindex={tab === 'text' ? 0 : -1}
          bind:this={textTab}
          onkeydown={(e) => moveTab(e, 'visual')}
          onclick={() => pickTab('text')}
        >
          <span aria-hidden="true">📖</span> Full rules
        </button>
      </div>
    {/if}

    {#if failed}
      <p class="fallback" role="status">Quick look couldn’t load. Showing Full rules.</p>
    {/if}

    {#if hasVisual}
      <div
        id={`${id}-panel`}
        role="tabpanel"
        aria-labelledby={`${id}-${tab}`}
        tabindex="0"
        class:rules={tab === 'text'}
      >
        {#if tab === 'text'}
          {@render children()}
        {:else if Guide}
          <Guide />
        {:else}
          <div class="loading" role="status" aria-busy="true">
            <span class="loading-copy">Loading visual guide…</span>
            <span class="skel" aria-hidden="true"></span>
            <span class="skel" aria-hidden="true"></span>
            <span class="skel" aria-hidden="true"></span>
          </div>
        {/if}
      </div>
    {:else}
      <div class="rules">{@render children()}</div>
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
  .fallback, .loading-copy { color: var(--text-dim); }
  .fallback { margin: 0 0 var(--s-3); }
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
