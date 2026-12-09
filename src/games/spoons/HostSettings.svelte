<script lang="ts">
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import { ROUND_CHOICES, type Settings } from './logic';
  import { host } from './host.svelte';
  import { loadSettings } from './store';

  let { onback }: { onback: () => void } = $props();
  const s = host.game?.settings ?? loadSettings();
  let rounds = $state(s.rounds);
  let speed = $state<Settings['speed']>(s.speed);

  const roundOptions = ROUND_CHOICES.map((r) => ({ value: r as number, label: `${r} rounds` }));
  const speedOptions: { value: Settings['speed']; label: string; tip: string }[] = [
    { value: 'normal', label: 'Normal', tip: '6 s per pass · 5 s to grab' },
    { value: 'chill', label: 'Chill', tip: '10 s per pass · 7 s to grab' },
  ];

  function done() {
    host.settings({ rounds, speed });
    onback();
  }
</script>

<Screen title="Table settings" {onback}>
  <div class="stack">
    <div class="field">
      <span class="lbl">Rounds</span>
      <Segmented label="Rounds" options={roundOptions} bind:value={rounds} />
    </div>
    <div class="field">
      <span class="lbl">Passing pace</span>
      <Segmented label="Passing pace" options={speedOptions} bind:value={speed} />
      <p class="note">{speed === 'chill' ? '10 seconds per pass beat · 7 seconds to grab a spoon.' : '6 seconds per pass beat · 5 seconds to grab a spoon.'}</p>
    </div>
  </div>
  {#snippet actions()}
    <Button size="lg" onclick={done}>Done</Button>
  {/snippet}
</Screen>

<style>
  .field { display: flex; flex-direction: column; gap: var(--s-1); }
  .lbl { font-weight: 600; font-size: 0.92rem; color: var(--text-dim); padding-left: var(--s-1); }
  .note { margin: 0; padding-left: var(--s-1); color: var(--text-dim); font-size: 0.88rem; }
</style>
