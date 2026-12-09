<script lang="ts">
  import { sfx } from '../lib/sound';
  import { haptic } from '../lib/haptics';

  // Pre-run privacy control on every Fizzwick Make prompt form: lets a player mark a new pack
  // Private before prompt #1 is sent, keeping it off Community and off shared AI keys from the
  // start. Matches ShareLine.svelte's pill and switch language.
  let { checked, onchange, locked = false }: {
    checked: boolean;
    onchange: (on: boolean) => void;
    /** Locked on when remaking a private source pack so the player clearly sees it stays private. */
    locked?: boolean;
  } = $props();

  const TIP = 'Keep this pack off Community and off shared AI keys from the first prompt.';

  function flip(e: Event & { currentTarget: HTMLInputElement }) {
    if (locked) { e.currentTarget.checked = true; return; }
    sfx.tick();
    haptic.light();
    onchange(e.currentTarget.checked);
  }
</script>

<div class="wrap">
  <div class="line" role="group" aria-label="Pack privacy">
    <span class="what">
      {#if locked}
        <span class="pill priv-pill"><span aria-hidden="true">🔒</span> Private (from private source)</span>
      {:else if checked}
        <span class="pill priv-pill"><span aria-hidden="true">🔒</span> Private</span>
      {:else}
        <span class="pill pub-pill"><span aria-hidden="true">🌍</span> Public</span>
      {/if}
    </span>
    {#if !locked}
      <label class="priv" data-tip={TIP}>
        <input type="checkbox" role="switch" {checked} onchange={flip} />
        <span class="track" aria-hidden="true"><span class="thumb"></span></span>
        <span>Private</span>
      </label>
    {/if}
  </div>
  <p class="sub">{TIP}</p>
</div>

<style>
  .wrap {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s-1) var(--s-2);
    min-height: var(--tap-min);
    min-width: 0;
    width: 100%;
    font-size: 0.85rem;
    color: var(--text-faint);
    line-height: 1.25;
  }
  .what {
    flex: 0 1 auto;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s-1) var(--s-2);
  }
  .pill {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 0.25em;
    padding: 2px var(--s-2);
    border-radius: var(--r-pill);
    font-weight: 700;
    white-space: nowrap;
    line-height: 1.3;
  }
  .pub-pill {
    background: color-mix(in srgb, var(--accent) 20%, var(--surface));
    color: color-mix(in srgb, var(--accent) 55%, var(--text));
    border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent);
  }
  .priv-pill {
    background: var(--surface-hi);
    color: var(--text-dim);
    border: 1px solid var(--line-strong);
  }
  .priv {
    position: relative;
    flex: none;
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: var(--s-1);
    min-height: var(--tap-min);
    padding: 0 var(--s-1);
    cursor: pointer;
    color: var(--text-dim);
    font-weight: 600;
    white-space: nowrap;
  }
  .priv input { position: absolute; opacity: 0; pointer-events: none; }
  .track {
    position: relative;
    flex: none;
    width: 30px;
    height: 18px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1px solid var(--line-strong);
    transition: background var(--dur) ease;
  }
  .thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--text-dim);
    transition: transform var(--dur) var(--ease-spring), background var(--dur) ease;
  }
  .priv input:checked + .track { background: var(--accent); border-color: var(--accent); }
  .priv input:checked + .track .thumb { transform: translateX(12px); background: var(--on-accent); }
  .priv input:focus-visible + .track { outline: 3px solid var(--accent); outline-offset: 2px; }
  .sub {
    margin: 0;
    font-size: 0.82rem;
    color: var(--text-faint);
    line-height: 1.3;
  }
</style>
