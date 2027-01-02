<script lang="ts">
  import { gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import AddBot from '../../components/room/AddBot.svelte';
  import ConnectionLink from '../../components/room/ConnectionLink.svelte';
  import LobbySeats from '../../components/room/LobbySeats.svelte';
  import Qr from '../../components/room/Qr.svelte';
  import SelfSeat from '../../components/room/SelfSeat.svelte';
  import StartButton from '../../components/room/StartButton.svelte';
  import { botLevel } from '../../lib/room/botLevel.svelte';
  import { isBot } from '../../lib/room/bots';
  import { brokerSetting } from '../../lib/room/broker';
  import { joinLink } from '../../lib/room/look';
  import { go } from '../../lib/router.svelte';
  import { unlockAudio } from '../../lib/sound';
  import { host } from './host.svelte';
  import { MAX_PLAYERS, MIN_PLAYERS } from './logic';
  import type { View } from './view';
  import {
    loadVoice,
    playCallout,
    preloadMahjongVoices,
    saveVoice,
    subscribeVoice,
    unlockMahjongSpeech,
    type VoiceMode,
  } from './voice';

  let {
    v,
    code,
    demo = false,
    canControl = true,
    brokerChanged,
    online,
    onkick,
    onrebroker,
  }: {
    v: View;
    code: string;
    demo?: boolean;
    canControl?: boolean;
    brokerChanged: number;
    online?: ReadonlySet<string>;
    onkick?: (pid: string) => void;
    onrebroker: () => void;
  } = $props();

  let voiceMode = $state<VoiceMode>(loadVoice().mode);

  $effect(() => {
    return subscribeVoice((next) => {
      voiceMode = next.mode;
    });
  });

  const VOICE_MODES: { value: VoiceMode; label: string; tip: string }[] = [
    { value: 'off', label: 'Off', tip: 'Silence spoken callouts on this device' },
    { value: 'en', label: 'EN', tip: 'English voice callouts on this device' },
    { value: 'yue', label: '廣東話', tip: 'Cantonese voice callouts on this device' },
    { value: 'both', label: 'Both', tip: 'Cantonese + English voice callouts on this device' },
  ];

  function setVoiceMode(mode: VoiceMode) {
    voiceMode = saveVoice({ mode }).mode;
    if (mode !== 'off') {
      unlockAudio();
      unlockMahjongSpeech();
      void preloadMahjongVoices();
      void playCallout('pong');
    }
  }

  const link = $derived.by(() => {
    void brokerChanged;
    return joinLink('mahjong', code, brokerSetting());
  });
  const me = $derived(v.players.find((p) => p.pid === host.localPid));
  const botCount = $derived(v.players.filter((p) => isBot(p.pid)).length);
  const openSeats = $derived(Math.max(0, MAX_PLAYERS - v.players.length));
  const timerLabel = $derived(v.settings.turnMs > 0 ? `${Math.round(v.settings.turnMs / 1000)}s turn` : 'Untimed');
  const summary = $derived(
    `${v.settings.hands} ${v.settings.hands === 1 ? 'hand' : 'hands'} · ${v.settings.minFan}+ Fan · ${timerLabel}${(v.settings.pace ?? 'normal') === 'fast' ? ' · Fast' : ''}${botCount || openSeats > 0 ? ` · ${botLevel.now === 'hard' ? 'Hard' : 'Easy'} bots` : ''}`,
  );
  const canStartNow = $derived(v.players.length >= MIN_PLAYERS && v.players.length <= MAX_PLAYERS);
</script>

<main class="lobby">
  <section class="qr" aria-label="Join on your phone">
    <h2>Join on your phone</h2>
    <div class="code-box"><Qr text={link} label="QR code to join room {code}" size={220} /></div>
    <strong aria-label="Room code {code.split('').join(' ')}">{code}</strong>
    <p class="muted">Scan the code or choose Join in {gameName('mahjong')}.</p>
    {#if v.spectators > 0}
      <p class="muted">👀 {v.spectators} {v.spectators === 1 ? 'spectator' : 'spectators'} watching</p>
    {/if}
  </section>

  <section class="room">
    <div class="head">
      <h2>Table · {v.players.length} / {MAX_PLAYERS}</h2>
    </div>

    {#if !demo}
      <SelfSeat
        name={me?.name}
        full={v.players.length >= MAX_PLAYERS}
        onplay={() => host.joinLocal()}
        onwatch={() => host.leaveLocal()}
      />
    {/if}

    {#if !demo && !me && v.players.length > 0}
      <p class="watch-note muted">
        Watch only — this device shows the Mahjong table without taking a seat.
      </p>
    {/if}

    {#if v.players.length}
      <LobbySeats
        players={v.players}
        {online}
        onkick={onkick
          ? (pid) => {
              if (pid !== host.localPid) onkick(pid);
            }
          : undefined}
      />
    {:else}
      <p class="empty muted">Waiting for players. Scan the code, tap Play above, or add bots.</p>
    {/if}

    {#if openSeats > 0 && v.players.length >= MIN_PLAYERS}
      <p class="fill-note">
        🤖 Starting now auto-fills the {openSeats === 1 ? '1 empty seat' : `${openSeats} empty seats`} with {botLevel.now === 'hard' ? 'Hard' : 'Easy'} bots.
      </p>
    {/if}

    {#if !demo}
      <AddBot onadd={() => host.addBot()} full={v.players.length >= MAX_PLAYERS} levels bots={botCount} />
    {/if}

    <div class="voice-quick">
      <span class="vq-lbl">🗣️ Callout voice</span>
      <Segmented
        label="Quick voice callout language"
        options={VOICE_MODES}
        bind:value={() => voiceMode, setVoiceMode}
      />
    </div>

    <div class="summary">
      <span>{summary}</span>
      <Button
        size="sm"
        variant="secondary"
        onclick={() => go('/mahjong/settings')}
        tip="Adjust match hands, minimum Fan, timer, hints and voice callouts"
      >
        Settings
      </Button>
    </div>

    <StartButton
      confirmOnly={!canControl}
      gate={host.startGate}
      size="lg"
      players={v.players}
      {online}
      disabled={!canStartNow}
      onstart={() => {
        unlockAudio();
        unlockMahjongSpeech();
        void preloadMahjongVoices();
        if (!demo) host.controlHere('start');
      }}
    >
      {v.players.length < MIN_PLAYERS
        ? 'Need at least 1 player'
        : v.players.length === 1
          ? 'Start Solo Mahjong'
          : `Start Mahjong (${v.players.length} seated)`}
    </StartButton>

    <ConnectionLink onchange={onrebroker} />
  </section>
</main>

<style>
  .lobby {
    flex: 1;
    display: grid;
    grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.15fr);
    align-items: center;
    gap: clamp(var(--s-4), 4vw, 4rem);
    width: min(100%, 1100px);
    margin: 0 auto;
    padding: var(--s-2) 0 var(--s-4);
  }
  section { display: grid; gap: var(--s-3); min-width: 0; }
  .qr { text-align: center; justify-items: center; }
  .qr h2, .head h2 { margin: 0; }
  .code-box {
    display: grid;
    place-items: center;
    max-width: 100%;
    padding: var(--s-2);
    border-radius: var(--r-lg);
    background: var(--bg-raised);
    box-shadow: var(--shadow);
  }
  .qr strong {
    color: var(--accent);
    font: 800 clamp(2.4rem, calc(7vw * var(--text-scale)), 4.6rem) / 1 var(--font-display);
    letter-spacing: 0.14em;
  }
  .head { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); flex-wrap: wrap; }
  .voice-quick {
    display: grid;
    gap: 6px;
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    background: var(--bg-sunk);
  }
  .vq-lbl {
    font-size: 0.85rem;
    font-weight: 700;
    color: var(--text-dim);
  }
  .summary, .empty, .watch-note, .fill-note {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    color: var(--text-dim);
    margin: 0;
    font-size: 0.9rem;
  }
  .fill-note {
    background: color-mix(in srgb, var(--accent) 12%, var(--bg-sunk));
    color: var(--text);
  }
  @media (max-width: 760px), (max-aspect-ratio: 1/1) {
    .lobby { grid-template-columns: 1fr; align-items: start; }
  }
</style>
