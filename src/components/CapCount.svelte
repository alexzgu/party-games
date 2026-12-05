<script lang="ts">
  import { sfx } from '../lib/sound';
  import { capDown, capLabel, capTyped, capUp, type Cap, type CapRange } from '../lib/cap';

  // "Up to [−] 60 words [+]": the most items Fizzwick may write. −/+ step; tapping the number
  // types one; + past the top of the steps is no cap ("any"), − from there comes back.
  let { value = $bindable(), range, noun }: { value: Cap; range: CapRange; noun: string } = $props();

  let typing = $state(false);
  let text = $state('');
  let input = $state<HTMLInputElement>();
  const label = $derived(capLabel(value, noun));

  function set(v: Cap) {
    value = v;
    sfx.tick();
  }
  function edit() {
    text = value === null ? '' : String(value);
    typing = true;
    queueMicrotask(() => input?.select());
  }
  function commit() {
    if (!typing) return;
    value = capTyped(text, value, range);
    typing = false;
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'Enter') { e.preventDefault(); commit(); }
    if (e.key === 'Escape') { e.preventDefault(); typing = false; }
  }
</script>

<div class="stepper" role="group" aria-label={label}>
  <span class="label">Up to</span>
  <div class="ctrl">
    <button type="button" class="step" onclick={() => set(capDown(value, range))} disabled={value !== null && value <= range.min}
      aria-label={value === null ? 'Set a cap' : 'Fewer'} data-tip={value === null ? 'Set a maximum cap' : undefined}>−</button>
    {#if typing}
      <input bind:this={input} bind:value={text} class="num" inputmode="numeric" pattern="[0-9]*" enterkeyhint="done" maxlength="3"
        aria-label="Most {noun}, {range.min} or more" onblur={commit} onkeydown={key} />
    {:else}
      <button type="button" class="num" onclick={edit} aria-label="{label}. Type a number" data-tip="Tap to type a cap">
        <b aria-live="polite">{value ?? 'any'}</b><small>{noun}</small>
      </button>
    {/if}
    <button type="button" class="step" onclick={() => set(capUp(value, range))} disabled={value === null}
      aria-label={value !== null && value >= range.max ? 'No cap' : 'More'} data-tip={value !== null && value >= range.max ? 'No cap: as many as he can' : undefined}>+</button>
  </div>
</div>

<style>
  .stepper { display: flex; align-items: center; justify-content: space-between; gap: var(--s-3);
    background: var(--surface); border-radius: var(--r-md); padding: var(--s-2) var(--s-2) var(--s-2) var(--s-4); }
  .label { font-weight: 600; }
  .ctrl { display: flex; align-items: center; gap: var(--s-2); }
  .step { width: 48px; height: 48px; border-radius: var(--r-pill); border: 0; background: var(--surface-hi);
    font-size: 1.5rem; font-weight: 700; line-height: 1; }
  .step:disabled { opacity: 0.35; }
  .num { width: 76px; height: 48px; padding: 0; border: 0; border-radius: var(--r-sm); background: transparent; color: inherit;
    display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1.05;
    font-family: var(--font-display); font-weight: 800; font-size: 1.3rem; font-variant-numeric: tabular-nums; text-align: center; }
  button.num small { font-family: var(--font-body); font-weight: 600; font-size: max(min(var(--text-floor), calc(0.7rem / var(--text-scale))), 0.7rem); color: var(--text-dim); }
  input.num { background: var(--bg-sunk); border: 1.5px solid var(--accent); min-height: 0; }
</style>
