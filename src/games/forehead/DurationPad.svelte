<script lang="ts">
  import Popup from '../../components/Popup.svelte';
  import { formatDuration, parseDurationInput } from './round';

  let { onset, onclose }: { onset: (seconds: number) => void; onclose: () => void } = $props();

  const keys = ['1', '2', '3', 'h', '4', '5', '6', 'm', '7', '8', '9', 's', ':', '0', '⌫', 'Clear'];
  let expression = $state('');
  const parsed = $derived(parseDurationInput(expression));

  function press(key: string) {
    if (key === 'Clear') expression = '';
    else if (key === '⌫') expression = expression.slice(0, -1);
    else if (expression.length < 24) expression += key;
  }

  function set() {
    if (parsed !== null) onset(parsed);
  }

  function keydown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const key = event.key.toLowerCase();
    // Popup handles Escape and keeps Tab within the keypad.
    if (key === 'enter') set();
    else if (key === 'backspace') press('⌫');
    else if (/^[0-9hms:]$/.test(key)) press(key);
    else return;
    event.preventDefault();
  }
</script>

<svelte:window onkeydown={keydown} />

<Popup title="Set duration" {onclose}>
  <div class="display" aria-live="polite">
    <strong>{expression || 'Enter a duration'}</strong>
    <span>{parsed === null ? '5 seconds to 3 hours, or 0 for no limit' : parsed === 0 ? 'No limit' : formatDuration(parsed)}</span>
  </div>
  <div class="keys">
    {#each keys as key (key)}
      <button type="button" aria-label={key === '⌫' ? 'Backspace' : undefined} onclick={() => press(key)}>{key}</button>
    {/each}
  </div>
  <button type="button" class="set" disabled={parsed === null} onclick={set}>Set</button>
</Popup>

<style>
  .display { display: grid; gap: var(--s-1); margin-bottom: var(--s-2); overflow-wrap: anywhere; }
  .display strong { font-size: 1.25rem; font-variant-numeric: tabular-nums; }
  .display span { color: var(--text-dim); font-size: 0.9rem; }
  .keys { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--s-1); }
  button {
    min-height: 44px; padding-inline: 2px; border: 1px solid var(--line); border-radius: var(--r-md);
    background: var(--bg-sunk); color: var(--text); font-weight: 700;
  }
  .set { width: 100%; margin-top: var(--s-2); background: var(--accent); color: var(--on-accent); }
  .set:disabled { opacity: 0.45; }
</style>
