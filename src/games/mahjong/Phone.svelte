<script lang="ts">
  import { untrack } from 'svelte';
  import { gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import Face from '../../components/Face.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Popup from '../../components/Popup.svelte';
  import Screen from '../../components/Screen.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import HostTools from '../../components/room/HostTools.svelte';
  import JoinRoom from '../../components/room/JoinRoom.svelte';
  import LobbySeats from '../../components/room/LobbySeats.svelte';
  import Moments from '../../components/room/Moments.svelte';
  import PausedCard from '../../components/room/PausedCard.svelte';
  import SeatWait from '../../components/room/SeatWait.svelte';
  import { matchCoach } from '../../lib/fizz/matchHelp.svelte';
  import { cleanCode } from '../../lib/room/code';
  import { back, route } from '../../lib/router.svelte';
  import { unlockAudio } from '../../lib/sound';
  import { holdAwake } from '../../lib/wakelock';
  import { advise } from './advisor';
  import { loadAdvisorPrefs, saveAdvisorPrefs, subscribeAdvisor } from './advisorPrefs';
  import { loadBgmPrefs, mahjongBgm, subscribeBgm } from './bgm';
  import ClaimBar from './ClaimBar.svelte';
  import { createMahjongCoach } from './coach';
  import { createCutInTracker } from './cutin.svelte';
  import CutInBanner from './CutInBanner.svelte';
  import { demo } from './demo';
  import HandRack from './HandRack.svelte';
  import HandsGuide from './HandsGuide.svelte';
  import HostStage from './HostStage.svelte';
  import { MIN_PLAYERS, NAME_MAX, type ClaimChoice } from './logic';
  import { claim, discard, hostCmd, phone, refusals, selfKong, selfWin } from './player.svelte';
  import Rules from './Rules.svelte';
  import TableView from './TableView.svelte';
  import type { TileId, TileKind } from './tiles';
  import type { View } from './view';
  import {
    loadViewPrefs,
    saveViewPrefs,
    subscribeViewPrefs,
    type TableViewMode,
  } from './viewPrefs';
  import {
    loadVoice,
    playCallout,
    saveVoice,
    subscribeVoice,
    unlockMahjongSpeech,
    type VoiceMode,
  } from './voice';
  import VoiceSettings from './VoiceSettings.svelte';
  import WinBreakdown from './WinBreakdown.svelte';

  const fixed = $derived(route.params.get('demo'));
  const routeCode = $derived(cleanCode(route.params.get('code') ?? ''));
  const v = $derived<View | null>(fixed ? demo(fixed, true) : phone.view);
  const pid = $derived(fixed ? 'p1' : phone.me?.pid ?? '');
  const isLeader = $derived(!!v && !v.spectator && v.hostPid === pid);
  const mySeatObj = $derived(v && v.mySeat !== null ? v.seats[v.mySeat] ?? null : null);

  const tracker = createCutInTracker();

  let now = $state(Date.now());
  let leaving = $state(false);
  let showVoice = $state(false);
  let handsOpen = $state(false);
  let tableView = $state<TableViewMode>(loadViewPrefs().tableView);
  let selectedKind = $state<TileKind | null>(null);
  let voiceMode = $state<VoiceMode>(loadVoice().mode);
  let bgmOn = $state(loadBgmPrefs().enabled);
  let advisorOn = $state<boolean>(loadAdvisorPrefs().enabled);
  let refusedBanner = $state(false);
  let highlightKinds = $state<number[]>([]);

  const advice = $derived(advisorOn && v ? advise(v) : null);

  const VOICE_MODES: { value: VoiceMode; label: string; tip: string }[] = [
    { value: 'off', label: 'Off', tip: 'Silence spoken callouts on this phone' },
    { value: 'en', label: 'EN', tip: 'English callouts on this phone' },
    { value: 'yue', label: '廣東話', tip: 'Cantonese callouts on this phone' },
  ];

  $effect(() => matchCoach.register(createMahjongCoach(() => v)));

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

  let lastHandKey = '';
  $effect(() => {
    const key = v ? `${v.id}:${v.handIndex}` : '';
    const unplayable =
      !v || v.spectator || v.mySeat === null || (v.phase !== 'discard' && v.phase !== 'claim');
    if (key !== lastHandKey || unplayable) {
      lastHandKey = key;
      selectedKind = null;
    }
  });

  $effect(() => {
    return subscribeVoice((next) => {
      voiceMode = next.mode;
    });
  });

  $effect(() => {
    return subscribeBgm((next) => {
      bgmOn = next.enabled;
    });
  });

  $effect(() => {
    if (fixed) return;
    const requested = routeCode;
    untrack(() => {
      if (requested && phone.me?.code !== requested) phone.leave();
      if (phone.link === 'idle' && phone.me?.code && phone.me.joined && (!requested || requested === phone.me.code)) {
        phone.rejoin();
      }
    });
  });

  $effect(() => {
    const t = setInterval(() => {
      now = Date.now();
    }, 200);
    return () => clearInterval(t);
  });

  const awake = $derived(!fixed && ['live', 'joining', 'lost'].includes(phone.link));
  $effect(() => {
    if (awake) return holdAwake();
  });

  // Brief notice if a move was refused by the host (e.g. stale turn after reconnect).
  let seenRefusals = 0;
  $effect(() => {
    const c = refusals.count;
    if (c === seenRefusals) return;
    seenRefusals = c;
    refusedBanner = true;
    const timer = setTimeout(() => {
      refusedBanner = false;
    }, 2400);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    if (!fixed) tracker.update(v);
  });

  $effect(() => () => {
    tracker.destroy();
    mahjongBgm.stop();
  });

  $effect(() => {
    const active = !fixed && !!v && (v.phase === 'discard' || v.phase === 'claim') && !v.paused;
    const tension = !!v && (v.wallLeft <= 20 || v.seats.some((s) => s.tenpai));
    mahjongBgm.sync(active, tension);
  });

  $effect(() => {
    if (v?.phase !== 'claim') highlightKinds = [];
  });

  const liveLeft = $derived(fixed ? (v?.left ?? null) : v ? phone.left(now) : null);

  function toggleBgm() {
    unlockAudio();
    unlockMahjongSpeech();
    bgmOn = mahjongBgm.setEnabled(!bgmOn).enabled;
  }

  function setVoiceMode(mode: VoiceMode) {
    voiceMode = saveVoice({ mode }).mode;
    if (mode !== 'off') {
      unlockAudio();
      unlockMahjongSpeech();
      void playCallout('pong');
    }
  }

  function onDiscard(tile: TileId) {
    if (fixed || !v) return;
    discard(v.at, tile);
  }

  function onClaim(choice: ClaimChoice) {
    if (fixed || !v) return;
    claim(v.at, choice);
  }

  function onSelfWin() {
    if (fixed || !v) return;
    selfWin(v.at);
  }

  function onSelfKong(kind: TileKind) {
    if (fixed || !v) return;
    selfKong(v.at, kind);
  }

  const mine = $derived.by(() => {
    if (fixed || !v || v.spectator || v.mySeat === null) return null;
    if (v.phase !== 'discard' && v.phase !== 'claim' && v.phase !== 'handOver' && v.phase !== 'over') return null;
    return {
      seat: `${v.code}/${pid}`,
      step: v.at,
      need: v.myTurn || (v.phase === 'claim' && v.claimOptions !== null && v.myClaim === null),
      done: v.phase === 'claim' && v.myClaim !== null,
      score: mySeatObj?.score ?? 0,
    };
  });
</script>

<Moments {mine} said="Call sent!" />
<CutInBanner cutIn={tracker.active} />
{#if !fixed}
  <SeatWait link={phone} />
{/if}

{#if !v || (!fixed && phone.stopped)}
  {#key routeCode}
    <JoinRoom
      game="mahjong"
      {phone}
      nameMax={NAME_MAX}
      rules={Rules}
      code={routeCode || phone.me?.code || ''}
      fixed={false}
      allowSpectate={true}
    />
  {/key}
{:else}
  <Screen
    title={gameName('mahjong')}
    onback={() => (fixed ? back('/mahjong') : (leaving = true))}
  >
    {#snippet trailing()}
      <div class="trail">
        <Button
          size="sm"
          variant="ghost"
          label="Winning hands and Fan guide"
          tip="View Mahjong winning hands and Fan guide"
          onclick={() => (handsOpen = true)}
        >
          🀄
        </Button>
        <Button
          size="sm"
          variant={bgmOn ? 'secondary' : 'ghost'}
          label={bgmOn ? 'Turn ambient Mahjong music off' : 'Turn ambient Mahjong music on'}
          tip="Toggle ambient Mahjong music"
          onclick={toggleBgm}
        >
          {bgmOn ? '🎵' : '🔇'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          label="Audio and voice settings"
          tip="Configure voice callouts, custom recordings, music, and beginner hints on this device"
          onclick={() => {
            unlockAudio();
            unlockMahjongSpeech();
            showVoice = true;
          }}
        >
          🗣️
        </Button>
        <HowTo><Rules /></HowTo>
      </div>
    {/snippet}

    {#if isLeader && !fixed && v.phase !== 'lobby' && v.phase !== 'over'}
      <div class="leader-row">
        <HostTools folds onresume={v.paused ? () => hostCmd('resume') : undefined}>
          <Button
            size="sm"
            variant="secondary"
            onclick={() => hostCmd(v.paused ? 'resume' : 'pause')}
            tip={v.paused ? 'Resumes the match on every phone' : 'Pauses the match on every phone'}
          >
            {v.paused ? 'Resume' : 'Pause'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onclick={() => hostCmd('skip')}
            tip="Advances the current turn or hand immediately"
          >
            {v.phase === 'handOver' ? 'Next hand' : 'Skip'}
          </Button>
        </HostTools>
      </div>
    {/if}

    <div class="play" inert={v.paused}>
      {#if !fixed && phone.link !== 'live'}
        <p class="lost" role="status">{phone.trouble || 'Reconnecting… stay on this screen'}</p>
      {/if}

      {#if refusedBanner}
        <p class="lost" role="status">Move already passed — synced to latest table.</p>
      {/if}

      {#if v.phase === 'lobby'}
        <div class="me-bar" class:spectator-bar={v.spectator}>
          <p>
            {#if v.spectator}
              <b>👀 Spectating</b> · Room {v.code}
            {:else if mySeatObj}
              <b><Face name={mySeatObj.name} />{mySeatObj.name}</b> · Room {v.code}
            {:else}
              <b>Room {v.code}</b>
            {/if}
          </p>
          {#if mySeatObj}
            <span class="my-score">{mySeatObj.score} pts</span>
          {/if}
        </div>

        <section class="lobby-phone">
          <h2>{v.spectator ? 'Watching the Mahjong Table' : 'Waiting for table to deal'}</h2>
          <LobbySeats players={v.players} />

          <div class="voice-quick">
            <span class="vq-lbl">🗣️ Your callout voice</span>
            <Segmented
              label="Phone callout language"
              options={VOICE_MODES}
              bind:value={() => voiceMode, setVoiceMode}
            />
          </div>

          {#if isLeader && !fixed && v.canStart && v.players.length >= MIN_PLAYERS}
            <Button
              size="lg"
              onclick={() => {
                unlockAudio();
                unlockMahjongSpeech();
                hostCmd('start');
              }}
              tip="Starts the match now; empty seats auto-fill with bots"
            >
              Start Mahjong
            </Button>
          {:else}
            <p class="muted">The host will start the match shortly. Empty seats auto-fill with bots.</p>
          {/if}
        </section>
      {:else if v.spectator}
        <HostStage
          {v}
          left={liveLeft}
          cutInActive={!!tracker.active}
          isController={false}
          {tableView}
        />
      {:else if v.phase === 'discard' || v.phase === 'claim'}
        <TableView
          {v}
          left={liveLeft}
          cutInActive={!!tracker.active}
          {tableView}
          {selectedKind}
        />
        {#if v.mySeat !== null}
          <div class="hand-area">
            {#if v.phase === 'claim'}
              <ClaimBar
                {v}
                left={liveLeft}
                {advice}
                onclaim={onClaim}
                onhighlight={(kinds) => (highlightKinds = kinds)}
              />
            {/if}
            <HandRack
              {v}
              {highlightKinds}
              {advice}
              ondiscard={onDiscard}
              onselfwin={onSelfWin}
              onselfkong={onSelfKong}
              onselectkind={(k) => (selectedKind = k)}
            />
          </div>
        {/if}
      {:else if v.phase === 'handOver' || v.phase === 'over'}
        <WinBreakdown
          {v}
          left={liveLeft}
          onnext={isLeader && !fixed ? () => hostCmd('skip') : undefined}
          onagain={isLeader && !fixed ? () => hostCmd('rematch') : undefined}
        />
      {/if}
    </div>

    {#if !fixed}
      <Button
        variant="ghost"
        onclick={() => (leaving = true)}
        tip="Leaves this room after asking; the same room code lets you back in"
      >
        Leave room
      </Button>
    {/if}

    {#if v.paused}
      <PausedCard onresume={isLeader && !fixed ? () => hostCmd('resume') : undefined} />
    {/if}
  </Screen>
{/if}

{#if showVoice}
  <Popup title="Audio & Helpers" onclose={() => (showVoice = false)}>
    <VoiceSettings
      showTableTab={true}
      {tableView}
      ontableview={(m) => {
        tableView = saveViewPrefs({ tableView: m }).tableView;
      }}
      {advisorOn}
      onadvisor={(on) => {
        advisorOn = saveAdvisorPrefs({ enabled: on }).enabled;
      }}
      onopenhands={() => {
        showVoice = false;
        handsOpen = true;
      }}
    />
  </Popup>
{/if}

{#if handsOpen}
  <Popup title="Winning hands & Fan" wide={true} onclose={() => (handsOpen = false)}>
    <HandsGuide minFan={v?.settings.minFan ?? 0} />
  </Popup>
{/if}

{#if leaving}
  <Popup title="Leave the table?" onclose={() => (leaving = false)}>
    <p>You can rejoin with the same room code at any time.</p>
    <div class="pop-acts">
      <Button
        variant="danger"
        onclick={() => {
          leaving = false;
          phone.leave();
          back('/mahjong');
        }}
        tip="Leaves the room now"
      >
        Leave
      </Button>
      <Button variant="secondary" onclick={() => (leaving = false)} tip="Stay at the table">
        Stay
      </Button>
    </div>
  </Popup>
{/if}

<style>
  .trail { display: inline-flex; align-items: center; gap: 2px; }
  .play { display: grid; gap: var(--s-2); padding-bottom: var(--s-3); min-width: 0; }
  .lost {
    margin: 0;
    padding: var(--s-2) var(--s-3);
    text-align: center;
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--c-pass) 18%, var(--surface));
    font-weight: 700;
    font-size: 0.9rem;
  }
  .me-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    color: var(--text-dim);
  }
  .me-bar p { margin: 0; overflow-wrap: anywhere; }
  .me-bar b { color: var(--accent); font-family: var(--font-display); }
  .my-score {
    padding: 3px 10px;
    border-radius: var(--r-pill);
    background: var(--surface);
    border: 1px solid var(--line-strong);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.88rem;
    color: var(--c-gold);
  }
  .me-bar.spectator-bar { font-size: 0.85rem; }
  .hand-area { position: relative; display: grid; gap: 0; min-width: 0; }
  .leader-row { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .lobby-phone { display: grid; gap: var(--s-3); }
  .lobby-phone h2 { margin: 0; }
  .voice-quick {
    display: grid;
    gap: 6px;
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    background: var(--bg-sunk);
  }
  .vq-lbl { font-size: 0.85rem; font-weight: 700; color: var(--text-dim); }
  .pop-acts { display: flex; flex-direction: column; gap: var(--s-2); margin-top: var(--s-3); }

  @media (orientation: landscape) and (max-height: 580px) {
    .play {
      gap: 4px;
      padding-bottom: 4px;
    }
    .leader-row {
      gap: 4px;
    }
  }
</style>
