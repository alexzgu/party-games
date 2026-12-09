<script lang="ts">
  import { hasKey, viaPass } from '../lib/claude';
  import { PROVIDER_CHOICES, PROVIDERS, type WizardProvider } from '../lib/providers';
  import { settings, saveSettings } from '../lib/settings.svelte';
  import { EFFORTS, modelFor } from '../lib/wizard';
  import { sfx } from '../lib/sound';
  import { haptic } from '../lib/haptics';
  import { libraryOn, sharesPacks, SHARED_NOTE } from '../lib/library';
  import { route } from '../lib/router.svelte';

  /** False on a form that adds to a saved pack (Add more): its save never shares, so the sharing note is left out. */
  let { shares = true }: { shares?: boolean } = $props();

  // "How hard Fizzwick tries": picks the model on the page where a pack is made. Three tiles
  // (emoji over a short name) like Segmented, since the names are too long for one pill row.
  const current = $derived(modelFor(settings.model));
  const hint = $derived(EFFORTS.find((e) => e.id === current)?.hint ?? '');
  const onPass = $derived(viaPass());
  const uid = $props.id();
  const providerLabel = (p: WizardProvider) => (p === 'auto' ? 'Auto' : PROVIDERS[p].short);
  const providerTip = (p: WizardProvider) => (p === 'auto' ? "Server default, with automatic failover if one provider is busy" : `Use ${PROVIDERS[p].label}`);
  // Every wizard form has this box, so it also says, once, that what Fizzwick makes is shared:
  // only for a game in the Community library (the page's first address part) on a phone with a pass.
  const shared = $derived(shares && sharesPacks() && libraryOn(route.path.split('/').filter(Boolean)[0] ?? ''));

  function pick(id: string) {
    if (id === settings.model) return;
    settings.model = id;
    saveSettings();
    sfx.tick();
    haptic.light();
  }

  function pickProvider(p: WizardProvider) {
    if (p === settings.provider) return;
    settings.provider = p;
    saveSettings();
    sfx.tick();
    haptic.light();
  }
</script>

{#if hasKey()}
  <div class="effort">
    <span class="lbl" id={uid}>Fizzwick’s pace</span>
    <div class="seg" role="radiogroup" aria-labelledby={uid}>
      {#each EFFORTS as e (e.id)}
        <button type="button" role="radio" aria-checked={e.id === current} class:on={e.id === current} onclick={() => pick(e.id)} data-tip={e.hint}>
          <span class="emoji" aria-hidden="true">{e.emoji}</span>
          <span>{e.label}</span>
        </button>
      {/each}
    </div>
    <p class="hint faint">{hint}</p>
    {#if onPass}
      <div class="provider-row">
        <span class="plbl" id={`${uid}-ai`}>AI</span>
        <div class="pseg" role="radiogroup" aria-labelledby={`${uid}-ai`}>
          {#each PROVIDER_CHOICES as p (p)}
            <button type="button" role="radio" aria-checked={p === settings.provider} class:on={p === settings.provider} onclick={() => pickProvider(p)} data-tip={providerTip(p)}>
              {providerLabel(p)}
            </button>
          {/each}
        </div>
      </div>
    {/if}
    {#if shared}<p class="hint faint shared">{SHARED_NOTE}</p>{/if}
  </div>
{/if}

<style>
  .effort { display: flex; flex-direction: column; gap: var(--s-1); }
  .lbl { font-weight: 600; color: var(--text-dim); font-size: 0.92rem; }
  .seg { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px; padding: 4px; background: var(--bg-sunk); border-radius: var(--r-md); border: 1.5px solid var(--line); }
  button {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    min-height: var(--tap-lg); padding: var(--s-2) var(--s-1); border: 0; border-radius: calc(var(--r-md) - 4px);
    background: transparent; color: var(--text-dim); font-family: var(--font-display); font-weight: 700; font-size: 0.95rem; line-height: 1.15;
    transition: background var(--dur) var(--ease-out), color var(--dur) ease, transform var(--dur-fast) var(--ease-out);
  }
  button:active { transform: scale(0.96); }
  .on { background: var(--accent); color: var(--on-accent); }
  .emoji { font-size: 1.3rem; }
  .hint { margin: 0; font-size: 0.9rem; }
  .shared { font-size: 0.82rem; }
  .provider-row { display: flex; align-items: center; gap: var(--s-2); margin-top: var(--s-1); }
  .plbl { flex: none; font-weight: 600; color: var(--text-dim); font-size: 0.85rem; }
  .pseg {
    flex: 1; min-width: 0; display: flex; flex-wrap: wrap; gap: 3px; padding: 3px;
    background: var(--bg-sunk); border-radius: var(--r-pill); border: 1.5px solid var(--line);
  }
  .pseg button {
    position: relative;
    flex: 1 1 auto; flex-direction: row; min-height: 36px; padding: 4px var(--s-2);
    border-radius: var(--r-pill); font-size: 0.85rem; white-space: nowrap;
  }
  .pseg button::after { content: ''; position: absolute; inset: -4px 0; }
</style>
