<script lang="ts">
  import Screen from '../../components/Screen.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import Toggle from '../../components/Toggle.svelte';
  import { botLevel, type BotLevel } from '../../lib/room/botLevel.svelte';
  import { loadAdvisorPrefs, saveAdvisorPrefs, subscribeAdvisor } from './advisorPrefs';
  import { host } from './host.svelte';
  import type { HandCount, MinFan, Pace, TurnTime } from './logic';
  import { loadSettings } from './store';
  import VoiceSettings from './VoiceSettings.svelte';

  let { onback }: { onback: () => void } = $props();

  const initial = host.game?.settings ?? loadSettings();
  let hands = $state<HandCount>(initial.hands);
  let minFan = $state<MinFan>(initial.minFan);
  let turnMs = $state<TurnTime>(initial.turnMs);
  let labels = $state<boolean>(initial.labels);
  let hints = $state<boolean>(initial.hints);
  let pace = $state<Pace>(initial.pace ?? 'normal');
  let advisorOn = $state<boolean>(loadAdvisorPrefs().enabled);

  $effect(() =>
    subscribeAdvisor((next) => {
      advisorOn = next.enabled;
    }),
  );

  function save() {
    host.settings({ hands, minFan, turnMs, labels, hints, pace });
  }

  const HAND_OPTIONS: { value: HandCount; label: string; tip: string }[] = [
    { value: 1, label: '1 Hand', tip: 'Quick single hand game' },
    { value: 4, label: '4 Hands', tip: 'One full East wind round (4 hands)' },
    { value: 8, label: '8 Hands', tip: 'East and South wind rounds (8 hands)' },
  ];

  const FAN_OPTIONS: { value: MinFan; label: string; tip: string }[] = [
    { value: 0, label: '0 Fan', tip: 'Beginner friendly — any valid 4 sets + pair can win (Chicken Hand)' },
    { value: 1, label: '1 Fan', tip: 'Requires at least 1 Fan (e.g. Dragon, Wind, All Chows, or Self-Draw)' },
    { value: 3, label: '3 Fan · HK', tip: 'Classic Hong Kong Old Style minimum of 3 Fan to win' },
  ];

  const TIMER_OPTIONS: { value: TurnTime; label: string; tip: string }[] = [
    { value: 25_000, label: '25s', tip: 'Brisk 25-second turn clock before auto-discard' },
    { value: 40_000, label: '40s', tip: 'Relaxed 40-second turn clock before auto-discard' },
    { value: 0, label: 'Off', tip: 'No turn timer — take as long as you like' },
  ];

  const BOT_OPTIONS: { value: BotLevel; label: string; tip: string }[] = [
    { value: 'easy', label: 'Easy', tip: 'Relaxed bots that play simple hands' },
    { value: 'hard', label: 'Hard', tip: 'Sharp bots that steer toward high-Fan Hong Kong hands' },
  ];

  const PACE_OPTIONS: { value: Pace; label: string; tip: string }[] = [
    { value: 'normal', label: 'Normal', tip: 'Played-out tile animations and 10s claim window for easy table reading' },
    { value: 'fast', label: 'Fast', tip: 'Snappier tile animations and 7s claim window for quick matches' },
  ];
</script>

<Screen title="Mahjong settings" {onback}>
  <section class="group">
    <h3>Match length</h3>
    <Segmented label="Number of hands" options={HAND_OPTIONS} bind:value={hands} onchange={save} />
  </section>

  <section class="group">
    <h3>Minimum Fan</h3>
    <Segmented label="Minimum Fan to win" options={FAN_OPTIONS} bind:value={minFan} onchange={save} />
  </section>

  <section class="group">
    <h3>Turn timer</h3>
    <Segmented label="Turn timer" options={TIMER_OPTIONS} bind:value={turnMs} onchange={save} />
  </section>

  <section class="group">
    <h3>Pace</h3>
    <Segmented label="Match pace" options={PACE_OPTIONS} bind:value={pace} onchange={save} />
  </section>

  <section class="group">
    <h3>Bot skill</h3>
    <Segmented
      label="How well bots play"
      options={BOT_OPTIONS}
      bind:value={() => botLevel.now, (l) => botLevel.set(l)}
    />
  </section>

  <section class="group">
    <h3>Table helpers</h3>
    <Toggle
      label="Tile corner labels"
      hint="Shows small numbers and letters (1–9, E/S/W/N, R/G/W) on every tile"
      bind:checked={labels}
      onchange={save}
    />
    <Toggle
      label="Tenpai hints (叫糊)"
      hint="Marks discards that leave you 1 tile away and shows waiting tiles"
      bind:checked={hints}
      onchange={save}
    />
    <div data-tip="Highlight the best tile to play from what you can see on the table">
      <Toggle
        label="Best-play hints (beginner)"
        hint="Highlight the best tile to play from what you can see on the table"
        bind:checked={advisorOn}
        onchange={() => {
          advisorOn = saveAdvisorPrefs({ enabled: advisorOn }).enabled;
        }}
      />
    </div>
  </section>

  <section class="group voice-box">
    <h3>Voice callouts (English &amp; 廣東話)</h3>
    <VoiceSettings />
  </section>
</Screen>

<style>
  .group { display: grid; gap: var(--s-2); }
  h3 {
    margin: 0;
    color: var(--text-dim);
    font-size: 0.85rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    font-family: var(--font-body);
    font-weight: 700;
  }
  .voice-box {
    padding: var(--s-3);
    border-radius: var(--r-md);
    background: var(--bg-raised);
    border: 1px solid var(--line);
  }
</style>
