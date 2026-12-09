<script lang="ts">
  import Button from '../../components/Button.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import DurationPad from './DurationPad.svelte';
  import Toggle from '../../components/Toggle.svelte';
  import { settings, saveSettings } from '../../lib/settings.svelte';
  import { unlockAudio, sfx } from '../../lib/sound';
  import { haptic } from '../../lib/haptics';
  import { formatDuration, MAX_CUSTOM_SECONDS, ROUND_LENGTHS, stepDuration } from './round';
  import { prefs, savePrefs, type Input } from './state.svelte';
  import { calibration } from './calibration.svelte';
  import { suggestPref } from '../../lib/prefLearn';

  // Shared Heads Down. round settings used both on Setup (above Start) and on Ready
  // ("Put it on your forehead") so players can tweak length, controls, feedback, sound or
  // vibration right before any round starts.
  let { onchange, oncalibrate, hasPics = false }: {
    onchange?: () => void;
    oncalibrate?: () => void;
    /** A picked pack has card pictures on this phone: offer to show or hide them. */
    hasPics?: boolean;
  } = $props();

  const lengths: { value: number | 'custom'; label: string; tip?: string }[] = [
    ...ROUND_LENGTHS.map((s) => ({ value: s, label: s === 120 ? '2m' : formatDuration(s) })),
    { value: 0, label: '∞', tip: 'No time limit' },
    { value: 'custom', label: 'Custom' },
  ];
  let custom = $state(false);
  let padOpen = $state(false);
  const length = $derived(custom || !lengths.some((o) => o.value === prefs.seconds) ? 'custom' : prefs.seconds);

  function chooseLength(value: number | 'custom') {
    custom = value === 'custom';
    if (value !== 'custom') setSeconds(value);
  }

  function setSeconds(seconds: number) {
    prefs.seconds = seconds;
    prefChanged();
  }
  const inputs: { value: Input; label: string }[] = [
    { value: 'tilt', label: '📱 Tilt' },
    { value: 'tap', label: '👆 Tap' },
    { value: 'both', label: 'Both' },
  ];
  const inputHelp: Record<Input, string> = {
    tilt: 'Tilt only: down for got it, up to pass. Taps do nothing (unless this phone cannot feel tilts).',
    tap: 'Tap only: right hand got it, left hand pass. Tilting does nothing.',
    both: 'Tilt or tap, whichever is handy: down or right hand for got it, up or left hand to pass.',
  };
  const feedbacks: { value: 'edge' | 'screen'; label: string }[] = [
    { value: 'edge', label: 'Edge' },
    { value: 'screen', label: 'Screen' },
  ];

  const sugSec = $derived(settings.learnPrefs ? suggestPref('forehead', 'seconds', ROUND_LENGTHS as readonly number[], 'roundSecs') : null);
  const sugIn = $derived(settings.learnPrefs ? suggestPref<Input>('forehead', 'input', ['tilt', 'tap', 'both']) : null);

  function applySuggestedSeconds() {
    if (!sugSec) return;
    custom = false;
    sfx.tick();
    haptic.light();
    setSeconds(sugSec.value);
  }

  function prefChanged() {
    savePrefs();
    onchange?.();
  }

  function soundChanged() {
    saveSettings();
    if (settings.sound) { unlockAudio(); sfx.correct(); }
  }

  function hapticsChanged() {
    saveSettings();
    if (settings.haptics) haptic.pass();
  }
</script>

<div class="stack">
  <div class="field">
    <span class="lbl">Round length</span>
    <div class="lengths">
      <Segmented label="Round length" options={lengths} bind:value={() => length, chooseLength} suggested={sugSec?.value} />
    </div>
    {#if length === 'custom'}
      <div class="stepper">
        <button type="button" aria-label="Decrease duration" disabled={prefs.seconds <= 15}
          onclick={() => setSeconds(stepDuration(prefs.seconds, -1))}>−</button>
        <button type="button" aria-label="Enter duration ({formatDuration(prefs.seconds)})" aria-haspopup="dialog"
          onclick={() => (padOpen = true)}>{formatDuration(prefs.seconds)} <span aria-hidden="true">⌨️</span></button>
        <button type="button" aria-label="Increase duration" disabled={prefs.seconds >= MAX_CUSTOM_SECONDS}
          onclick={() => setSeconds(stepDuration(prefs.seconds, 1))}>+</button>
      </div>
      {#if padOpen}
        <DurationPad onclose={() => (padOpen = false)} onset={(seconds) => { setSeconds(seconds); padOpen = false; }} />
      {/if}
    {/if}
    {#if sugSec && sugSec.value !== prefs.seconds}
      <button type="button" class="usual" onclick={applySuggestedSeconds}>
        {sugSec.kind === 'usual' ? 'Use your usual:' : 'Suggested:'} {formatDuration(sugSec.value)}
      </button>
    {/if}
  </div>
  <div class="field">
    <span class="lbl">Controls</span>
    <Segmented label="Controls" options={inputs} bind:value={prefs.input} suggested={sugIn?.value} onchange={prefChanged} />
    <p class="faint small">{inputHelp[prefs.input]}</p>
  </div>
  <div class="field">
    <span class="lbl">Score flash</span>
    <Segmented label="Score flash" options={feedbacks} bind:value={settings.headsDownFeedback} onchange={saveSettings} />
    <p class="faint small">{settings.headsDownFeedback === 'edge' ? 'Only the matching edge glows green or amber.' : 'The whole screen flashes on every got it or pass.'}</p>
  </div>
  {#if hasPics}
    <Toggle label="Show card pictures" bind:checked={prefs.showImages} onchange={prefChanged} />
  {/if}
  <Toggle label="Sound" bind:checked={settings.sound} onchange={soundChanged} />
  <Toggle label="Vibration" bind:checked={settings.haptics} onchange={hapticsChanged} />
  {#if prefs.input !== 'tap' && oncalibrate}
    <Button variant="secondary" onclick={oncalibrate} tip="Teaches this phone how you tilt, for reliable scoring">
      {calibration.th ? 'Recalibrate tilt' : 'Calibrate tilt'}
    </Button>
  {/if}
</div>

<style>
  .small { font-size: 0.9rem; margin: 0; padding: 0 var(--s-1); }
  .field { display: flex; flex-direction: column; gap: var(--s-1); }
  .lbl { font-weight: 600; font-size: 0.92rem; color: var(--text-dim); padding-left: var(--s-1); }
  .lengths :global(button) { padding-inline: 3px; font-size: 0.9rem; }
  .stepper { display: grid; grid-template-columns: 44px minmax(0, 1fr) 44px; gap: var(--s-1); }
  .stepper button {
    min-height: 44px; border: 1px solid var(--line); border-radius: var(--r-md);
    background: var(--bg-sunk); color: var(--text); font-weight: 700;
  }
  .stepper button:disabled { opacity: 0.45; }
  .usual {
    align-self: flex-start; border: 0; background: none; padding: 2px var(--s-1);
    color: var(--accent); font-weight: 700; font-size: 0.88rem; text-decoration: underline; text-underline-offset: 3px;
  }
</style>
