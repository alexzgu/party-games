<script lang="ts">
  import { untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import Popup from '../../components/Popup.svelte';
  import Toggle from '../../components/Toggle.svelte';
  import Moments from '../../components/room/Moments.svelte';
  import RoomHostShell from '../../components/room/RoomHostShell.svelte';
  import { matchCoach } from '../../lib/fizz/matchHelp.svelte';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { route } from '../../lib/router.svelte';
  import { unlockAudio } from '../../lib/sound';
  import { holdAwake } from '../../lib/wakelock';
  import { advise } from './advisor';
  import { loadAdvisorPrefs, saveAdvisorPrefs, subscribeAdvisor } from './advisorPrefs';
  import { loadBgmPrefs, mahjongBgm, subscribeBgm } from './bgm';
  import { createMahjongCoach } from './coach';
  import { createCutInTracker } from './cutin.svelte';
  import CutInBanner from './CutInBanner.svelte';
  import { demo } from './demo';
  import { host } from './host.svelte';
  import HostLobby from './HostLobby.svelte';
  import HostStage from './HostStage.svelte';
  import LocalPlay from './LocalPlay.svelte';
  import Rules from './Rules.svelte';
  import { view } from './view';
  import { preloadMahjongVoices, unlockMahjongSpeech } from './voice';
  import VoiceSettings from './VoiceSettings.svelte';

  const fixed = $derived(route.params.get('demo'));
  const game = $derived(host.game);
  const publicView = $derived(
    fixed
      ? demo(fixed, false)
      : game
        ? view(game, host.now, undefined, {
            spectator: true,
            spectators: host.spectatorCount,
            online: host.online,
            hostPid: host.hostPid,
          })
        : null,
  );
  // When hosting and playing, render the host's rotated seat view on the table (still strictly private).
  const v = $derived(!fixed && host.localPid && host.localView ? host.localView : publicView);
  // publicView ticks every 250ms from host.now while host.localView is cached between state changes.
  const liveLeft = $derived(publicView?.left ?? v?.left ?? null);

  const code = $derived(fixed ? 'MHJG' : game?.code ?? '');
  const playing = $derived(!!v && v.phase !== 'lobby' && v.phase !== 'over');
  const canControl = $derived(!!fixed || host.canControlHere);
  const leader = $derived(game?.players.find((p) => p.pid === host.hostPid)?.name);
  const kickable = $derived(
    game ? game.players.filter((p) => p.pid !== host.localPid && !game.kicked.includes(p.pid)) : [],
  );
  const recoverable = $derived(game ? game.players.filter((p) => p.pid !== host.localPid) : []);

  const skipLabel = $derived(
    v?.phase === 'handOver'
      ? v.handIndex + 1 >= v.totalHands
        ? 'Results'
        : 'Next hand'
      : v?.phase === 'claim'
        ? 'Resolve'
        : 'Auto-play',
  );
  const skipTip = $derived(
    v?.phase === 'handOver'
      ? 'Advances to the next hand immediately'
      : v?.phase === 'claim'
        ? 'Resolves open claims immediately'
        : 'Auto-discards for the active seat to keep the table moving',
  );

  const tracker = createCutInTracker();

  let brokerChanged = $state(0);
  let showVoice = $state(false);
  let bgmOn = $state(loadBgmPrefs().enabled);
  let advisorOn = $state<boolean>(loadAdvisorPrefs().enabled);

  const localSource = $derived(fixed ? v : host.localView);
  const advice = $derived(advisorOn && localSource ? advise(localSource) : null);

  function rebroker() {
    brokerChanged++;
    if (!fixed) host.rebroker();
  }

  $effect(() => matchCoach.register(createMahjongCoach(() => v)));

  $effect(() =>
    subscribeAdvisor((next) => {
      advisorOn = next.enabled;
    }),
  );

  $effect(() => {
    return subscribeBgm((next) => {
      bgmOn = next.enabled;
    });
  });

  $effect(() => {
    if (playing && !fixed) void preloadMahjongVoices();
  });

  $effect(() => {
    if (fixed) return;
    untrack(() => {
      void host.open();
    });
    return holdAwake();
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

  function toggleBgm() {
    unlockAudio();
    unlockMahjongSpeech();
    void preloadMahjongVoices();
    bgmOn = mahjongBgm.setEnabled(!bgmOn).enabled;
  }
</script>

<RoomHostShell
  game="mahjong"
  session={host}
  {code}
  {playing}
  paused={!!v?.paused}
  {canControl}
  players={v?.players ?? []}
  {kickable}
  {recoverable}
  demo={!!fixed}
  folds={true}
  showCodeChip={true}
  rules={Rules}
  onpause={() => {
    if (!fixed) host.controlHere('pause');
  }}
  onskip={() => {
    if (!fixed) host.controlHere('skip');
  }}
  {skipLabel}
  {skipTip}
  onrebroker={rebroker}
  copy={{
    closeBody: `This closes room ${code} and sends every phone back to the start.${playing ? ' The current match ends.' : ''}`,
    leaveSeatBody:
      'You’ll step out of playing while this device keeps the room open in watch-only mode. You can join again in the next lobby.',
    playersBody: 'A removed player leaves the table and can’t rejoin this room.',
  }}
>
  {#snippet header()}
    {#if !canControl && leader}
      <span class="meta">{leader} is hosting</span>
    {/if}
  {/snippet}

  {#snippet tools()}
    <Button
      size="sm"
      variant={bgmOn ? 'primary' : 'secondary'}
      onclick={toggleBgm}
      tip="Toggle ambient Mahjong music"
    >
      {bgmOn ? '🎵 Music On' : '🎵 Music Off'}
    </Button>
    <Button
      size="sm"
      variant="secondary"
      onclick={() => {
        unlockAudio();
        unlockMahjongSpeech();
        void preloadMahjongVoices();
        showVoice = true;
      }}
      tip="Configure voice callouts, custom recordings, music, and beginner hints on this device"
    >
      🗣️ Audio
    </Button>
  {/snippet}

  {#snippet children({ askKick, askClose })}
    {#if v}
      {#if v.phase === 'lobby'}
        <HostLobby
          {v}
          {code}
          demo={!!fixed}
          {canControl}
          {brokerChanged}
          online={fixed ? undefined : host.online}
          onkick={fixed ? undefined : askKick}
          onrebroker={rebroker}
        />
      {:else}
        <HostStage
          {v}
          left={liveLeft}
          cutInActive={!!tracker.active}
          isController={canControl}
          onnext={canControl
            ? () => {
                if (!fixed) host.controlHere('skip');
              }
            : undefined}
          onagain={canControl
            ? () => {
                if (!fixed) host.controlHere('rematch');
              }
            : undefined}
          onclose={askClose}
        >
          {#snippet local()}
            {#if fixed && v.mySeat !== null}
              <LocalPlay
                {v}
                left={liveLeft}
                {advice}
                ondiscard={() => {}}
                onclaim={() => {}}
                onselfwin={() => {}}
                onselfkong={() => {}}
              />
            {:else if !fixed && host.localPid && host.localView}
              <LocalPlay
                v={host.localView}
                left={liveLeft}
                {advice}
                ondiscard={(tile) => host.localDiscard(tile)}
                onclaim={(choice) => host.localClaim(choice)}
                onselfwin={() => host.localSelfWin()}
                onselfkong={(kind) => host.localSelfKong(kind)}
              />
            {/if}
          {/snippet}
        </HostStage>
      {/if}
    {:else}
      <p class="muted">{host.link.elsewhere ? ELSEWHERE : 'Opening room…'}</p>
    {/if}
  {/snippet}

  {#snippet overlays()}
    <CutInBanner cutIn={tracker.active} />

    {#if showVoice}
      <Popup title="Audio & Helpers" onclose={() => (showVoice = false)}>
        <div class="audio-pop">
          <div class="helper-box" data-tip="Highlight the best tile to play from what you can see on the table">
            <Toggle
              label="Beginner best-play hints"
              hint="Highlight the best tile to play from what you can see on the table"
              bind:checked={advisorOn}
              onchange={() => {
                advisorOn = saveAdvisorPrefs({ enabled: advisorOn }).enabled;
              }}
            />
          </div>
          <VoiceSettings />
        </div>
      </Popup>
    {/if}

    {#if !fixed}
      <Moments
        mine={host.localView && host.localPid
          ? {
              seat: host.localPid,
              step: host.localView.at,
              need:
                host.localView.myTurn ||
                (host.localView.phase === 'claim' &&
                  host.localView.claimOptions !== null &&
                  host.localView.myClaim === null),
              done: host.localView.phase === 'claim' && host.localView.myClaim !== null,
              score: host.localView.players.find((p) => p.pid === host.localPid)?.score,
            }
          : null}
        said="Call sent!"
      />
    {/if}
  {/snippet}
</RoomHostShell>

<style>
  .meta { color: var(--text-dim); font-size: 0.9rem; }
  .audio-pop { display: grid; gap: var(--s-3); }
  .helper-box {
    border-radius: var(--r-md);
    border: 1px solid var(--line);
    overflow: hidden;
  }
</style>
