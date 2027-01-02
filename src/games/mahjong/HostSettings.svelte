<script lang="ts">
  import Button from '../../components/Button.svelte';
  import Popup from '../../components/Popup.svelte';
  import Screen from '../../components/Screen.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import Toggle from '../../components/Toggle.svelte';
  import { botLevel, type BotLevel } from '../../lib/room/botLevel.svelte';
  import { loadAdvisorPrefs, saveAdvisorPrefs, subscribeAdvisor } from './advisorPrefs';
  import HandsGuide from './HandsGuide.svelte';
  import { host } from './host.svelte';
  import {
    clampHands,
    clampTurnSec,
    MAX_HANDS,
    MAX_TURN_SEC,
    MIN_HANDS,
    TURN_STEP_SEC,
    type HandCount,
    type MinFan,
    type Pace,
    type TurnTime,
  } from './logic';
  import ScrubNumber from './ScrubNumber.svelte';
  import { loadSettings } from './store';
  import {
    loadViewPrefs,
    saveViewPrefs,
    subscribeViewPrefs,
    type TableViewMode,
  } from './viewPrefs';
  import VoiceSettings from './VoiceSettings.svelte';

  let { onback }: { onback: () => void } = $props();

  const initial = host.game?.settings ?? loadSettings();
  let hands = $state<HandCount>(initial.hands);
  let minFan = $state<MinFan>(initial.minFan);
  let turnMs = $state<TurnTime>(initial.turnMs);
  let turnSec = $state<number>(Math.round(initial.turnMs / 1000));
  let labels = $state<boolean>(initial.labels);
  let hints = $state<boolean>(initial.hints);
  let pace = $state<Pace>(initial.pace ?? 'normal');
  let advisorOn = $state<boolean>(loadAdvisorPrefs().enabled);
  let tableView = $state<TableViewMode>(loadViewPrefs().tableView);
  let handsOpen = $state(false);

  $effect(() =>
    subscribeAdvisor((next) => {
      advisorOn = next.enabled;
    }),
  );

  $effect(() =>
    subscribeViewPrefs((next) => {
      tableView = next.tableView;
    }),
  );

  function save() {
    host.settings({ hands, minFan, turnMs, labels, hints, pace });
  }

  const FAN_OPTIONS: { value: MinFan; label: string; tip: string }[] = [
    { value: 0, label: '0 Fan', tip: 'Beginner friendly — any valid 4 sets + pair can win (Chicken Hand)' },
    { value: 1, label: '1 Fan', tip: 'Requires at least 1 Fan (e.g. Dragon, Wind, All Chows, or Self-Draw)' },
    { value: 3, label: '3 Fan · HK', tip: 'Classic Hong Kong Old Style minimum of 3 Fan to win' },
  ];

  const BOT_OPTIONS: { value: BotLevel; label: string; tip: string }[] = [
    { value: 'easy', label: 'Easy', tip: 'Relaxed bots that play simple hands' },
    { value: 'hard', label: 'Hard', tip: 'Sharp bots that steer toward high-Fan Hong Kong hands' },
  ];

  const PACE_OPTIONS: { value: Pace; label: string; tip: string }[] = [
    { value: 'normal', label: 'Normal', tip: 'Played-out tile animations and 10s claim window for easy table reading' },
    { value: 'fast', label: 'Fast', tip: 'Snappier tile animations and 7s claim window for quick matches' },
  ];

  const VIEW_OPTIONS: { value: TableViewMode; label: string; tip: string }[] = [
    {
      value: 'immersive',
      label: '3D Board',
      tip: '2.5D perspective Mahjong board with walls and standing opponent racks',
    },
    {
      value: 'compact',
      label: 'Compact',
      tip: 'Flat top-down Mahjong table layout',
    },
  ];
</script>

<Screen title="Mahjong settings" {onback}>
  <section class="group">
    <h3>Match length</h3>
    <ScrubNumber
      label="Match length in rounds"
      bind:value={hands}
      min={MIN_HANDS}
      max={MAX_HANDS}
      step={1}
      unit="round"
      unitPlural="rounds"
      normalize={clampHands}
      tip="Slide left or right to change rounds, or tap to type a number"
      onchange={save}
    />
  </section>

  <section class="group">
    <h3>Minimum Fan</h3>
    <Segmented label="Minimum Fan to win" options={FAN_OPTIONS} bind:value={minFan} onchange={save} />
  </section>

  <section class="group">
    <h3>Turn timer</h3>
    <ScrubNumber
      label="Turn timer in seconds"
      bind:value={turnSec}
      min={0}
      max={MAX_TURN_SEC}
      step={TURN_STEP_SEC}
      snapOnScrub={true}
      zeroLabel="Off"
      unit="s"
      normalize={clampTurnSec}
      tip="Slide in 15-second steps (0 = Off), or tap to type any whole number of seconds"
      onchange={(s) => {
        turnMs = s * 1000;
        save();
      }}
    />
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
    <h3>Board layout</h3>
    <Segmented
      label="Board layout"
      options={VIEW_OPTIONS}
      bind:value={() => tableView, (m) => {
        tableView = saveViewPrefs({ tableView: m }).tableView;
      }}
    />
  </section>

  <section class="group">
    <h3>Table helpers</h3>
    <Toggle
      label="Tile corner labels"
      tip="Shows small numbers and letters (1–9, E/S/W/N, R/G/W) on every tile"
      bind:checked={labels}
      onchange={save}
    />
    <Toggle
      label="Ready-hand hints (叫糊)"
      tip="Marks discards that leave you 1 tile from winning (Tenpai) and shows waiting tiles"
      bind:checked={hints}
      onchange={save}
    />
    <Toggle
      label="Best-play hints (beginner)"
      tip="Highlight the best tile to play from what you can see on the table"
      bind:checked={advisorOn}
      onchange={() => {
        advisorOn = saveAdvisorPrefs({ enabled: advisorOn }).enabled;
      }}
    />
    <Button
      variant="secondary"
      onclick={() => (handsOpen = true)}
      tip="Open the visual Hong Kong Mahjong winning hands and Fan guide"
    >
      🀄 Winning hands &amp; Fan guide
    </Button>
  </section>

  <section class="group voice-box">
    <h3>Audio &amp; callouts</h3>
    <VoiceSettings showTableTab={false} />
  </section>
</Screen>

{#if handsOpen}
  <Popup title="Winning hands & Fan" wide={true} onclose={() => (handsOpen = false)}>
    <HandsGuide {minFan} />
  </Popup>
{/if}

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
