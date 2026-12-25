<script lang="ts">
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import { BLIND_CHOICES, RISE_CHOICES, STACK_CHOICES, TURN_TIMES } from './logic';
  import { host } from './host.svelte';
  import { loadSettings } from './store';

  let { onback }: { onback: () => void } = $props();
  const s = host.game?.settings ?? loadSettings();
  let chips = $state(s.chips);
  let blind = $state(s.blind);
  let rise = $state(s.rise ?? 0);
  let seconds = $state(s.seconds);

  const stackOptions = STACK_CHOICES.map((c) => ({ value: c as number, label: String(c) }));
  const blindOptions = BLIND_CHOICES.map((b) => ({ value: b as number, label: `${b}/${b * 2}` }));
  const riseOptions = RISE_CHOICES.map((r) => ({ value: r as number, label: r ? `Every ${r} hands` : 'Never' }));
  const timeOptions = TURN_TIMES.map((t) => ({ value: t as number, label: t ? `${t}s` : 'Off' }));

  function done() {
    host.settings({ chips, blind, rise, seconds });
    onback();
  }
</script>

<Screen title="Table settings" {onback}>
  <div class="stack">
    <div class="field">
      <span class="lbl">Starting chips</span>
      <Segmented label="Starting chips" options={stackOptions} bind:value={chips} />
    </div>
    <div class="field">
      <span class="lbl">Blinds (Small / Big)</span>
      <Segmented label="Blinds" options={blindOptions} bind:value={blind} />
    </div>
    <div class="field">
      <span class="lbl">Blinds double</span>
      <Segmented label="Blinds double" options={riseOptions} bind:value={rise} />
    </div>
    <div class="field">
      <span class="lbl">Seconds per turn</span>
      <Segmented label="Seconds per turn" options={timeOptions} bind:value={seconds} />
    </div>
  </div>
  {#snippet actions()}
    <Button size="lg" onclick={done}>Done</Button>
  {/snippet}
</Screen>

<style>
  .field { display: flex; flex-direction: column; gap: var(--s-1); }
  .lbl { font-weight: 600; font-size: 0.92rem; color: var(--text-dim); padding-left: var(--s-1); }
</style>
