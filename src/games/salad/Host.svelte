<script lang="ts">
  import { untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import Avatar from '../../components/room/Avatar.svelte';
  import Confetti from '../../components/room/Confetti.svelte';
  import RoomHostShell from '../../components/room/RoomHostShell.svelte';
  import TapToFinish from '../../components/room/TapToFinish.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import { brokerSetting } from '../../lib/room/broker';
  import { hostCues } from '../../lib/room/hostCues.svelte';
  import type { StepKind } from '../../lib/room/hostCues';
  import { joinLink } from '../../lib/room/look';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { go, route } from '../../lib/router.svelte';
  import { holdAwake } from '../../lib/wakelock';
  import Clues from './Clues.svelte';
  import { demoHost } from './demo';
  import Guesses from './Guesses.svelte';
  import { host, packNames } from './host.svelte';
  import HostLobby from './HostLobby.svelte';
  import Phone from './Phone.svelte';
  import { phone } from './player.svelte';
  import Reveal from './Reveal.svelte';
  import Rules from './Rules.svelte';
  import Standings from './Standings.svelte';
  import { awayWords, publicView } from './view';

  const demo = route.params.get('demo');
  const fixed = demo === null ? null : demoHost(demo);
  const game = $derived(fixed?.game ?? host.game);
  const online = $derived(fixed?.online ?? host.online);
  const now = $derived(fixed?.now ?? host.now);
  const view = $derived(game && publicView(game, '', now));
  const code = $derived(view?.code ?? game?.code ?? '');
  const presenter = $derived(view?.players.find((p) => p.pid === view?.presenter));
  const selectedPacks = $derived(game ? packNames(game.packIds) : []);
  const playing = $derived(!!game && game.phase !== 'lobby' && game.phase !== 'over');
  const timed = $derived(Boolean(view && view.left !== null));
  const roundPlayers = $derived(view?.players.filter((p) => !p.kicked && game?.order.includes(p.pid)) ?? []);
  const ready = $derived(roundPlayers.filter((p) => view?.progress.includes(p.pid)).length);
  const skipLabel = $derived(
    view?.phase === 'pick' ? 'End picking' : view?.phase === 'prepare' ? 'End preparation' : view?.phase === 'present' ? 'Skip turn' : '',
  );
  const skipTip = $derived(
    view?.phase === 'pick'
      ? 'Stops waiting; undecided players get one of their secrets'
      : view?.phase === 'prepare'
        ? 'Stops waiting; unfinished opening clues are filled in'
        : 'Ends this turn now and shows the secret',
  );
  let brokerChanged = $state(0);
  const link = $derived.by(() => {
    void brokerChanged;
    return view ? joinLink('salad', view.code, brokerSetting()) : '';
  });
  // The host's own pause; `view.paused` is also on while a presenter's turn is on hold.
  const hostPaused = $derived(view?.hostPaused ?? false);
  const activePlayers = $derived(view ? view.players.filter((p) => !p.kicked) : []);
  let stepAt = 0;

  $effect(() => {
    if (fixed) return;
    untrack(() => {
      void host.open();
    });
    return holdAwake();
  });

  let previous = '';
  $effect(() => {
    if (!view || fixed) return;
    const key = `${view.round}:${view.phase}:${view.at}`;
    if (key === previous) return;
    stepAt = performance.now();
    previous = key;
  });

  const KIND: Partial<Record<string, StepKind>> = { pick: 'work', prepare: 'work', present: 'vote', reveal: 'reveal', over: 'over' };
  hostCues(() =>
    !view || fixed
      ? null
      : { step: `${view.round}:${view.phase}:${view.at}`, kind: KIND[view.phase] ?? 'quiet', got: view.progress.length, left: view.left, paused: view.paused },
  );

  function skip() {
    if (fixed || performance.now() - stepAt < 800) return;
    stepAt = performance.now();
    host.skip();
  }

  function togglePause() {
    if (fixed || !timed) return;
    host.pause();
  }

  function rebroker() {
    brokerChanged++;
    if (!fixed) host.rebroker();
  }

  /** Whoever opened the room plays: their own player screen, with the host's buttons on it. */
  const playingHere = $derived(!fixed && !!host.localPid && !!phone.view && !!view?.phase && view.phase !== 'lobby');
</script>

<RoomHostShell
  game="salad"
  session={host}
  {code}
  {playing}
  paused={hostPaused}
  demo={Boolean(fixed)}
  players={activePlayers}
  recoverable={game?.players ?? []}
  usePhone={playingHere}
  rules={Rules}
  onpause={timed ? togglePause : undefined}
  onskip={playing && skipLabel ? skip : undefined}
  {skipLabel}
  {skipTip}
  onrebroker={rebroker}
  copy={{
    closeBody: `This closes room ${code} and sends every phone back to the start.${playing ? ' The game ends.' : ''}`,
    keepLabel: 'Keep playing',
    leaveSeatBody: 'You’ll sit out the rest of this game while this device keeps the room open in watch-only mode. You can take a seat again in the next lobby.',
  }}
>
  {#snippet header()}
    {#if view && view.phase !== 'lobby'}
      <span class="round">Round {view.round} of 2</span>
    {/if}
  {/snippet}

  {#snippet phoneTools()}
    {#if view?.phase === 'over'}
      <Button size="sm" onclick={() => host.rematch()} tip="Back to the lobby with the same players, scores at zero">Lobby</Button>
    {:else if view?.phase === 'reveal' || view?.phase === 'scores'}
      <Button size="sm" onclick={skip} tip="Moves on to the next step immediately">Next</Button>
    {/if}
  {/snippet}

  {#snippet phone(hosted)}
    <Phone {hosted} />
  {/snippet}

  {#snippet children({ askClose })}
    <div class="stage-wrap">
      <TapToFinish>
        {#if view && game}
          {#if view.phase === 'lobby'}
            <HostLobby
              players={view.players}
              {online}
              code={view.code}
              {link}
              packNames={selectedPacks}
              onstart={() => { if (!fixed) host.start(); }}
              onkick={(pid) => { if (!fixed) host.kick(pid); }}
              onsettings={() => go('/salad/settings')}
              onrebroker={rebroker}
            />
          {:else if view.phase === 'pick' || view.phase === 'prepare'}
            <section class="progress" aria-label="Round progress">
              <div class="headline">
                <div>
                  <h2>{view.phase === 'pick' ? 'Pick a secret' : 'Build your opening clue'}</h2>
                  <p class="muted">{ready} of {roundPlayers.length} ready</p>
                </div>
                <Timer left={view.left} total={view.span} paused={view.paused} />
              </div>
              <ul>
                {#each roundPlayers as p (p.pid)}
                  {@const complete = view.progress.includes(p.pid)}
                  <li class:arrives={complete} class:ready={complete}>
                    <Avatar name={p.name} color={p.seat} dim={!online.has(p.pid)} />
                    <b>{p.name}</b><span>{complete ? 'Ready' : online.has(p.pid) ? 'Thinking' : 'Away'}</span>
                  </li>
                {/each}
              </ul>
            </section>
          {:else if view.phase === 'present'}
            {#key view.serial}
              <section class="turn" aria-label="Current turn">
                <div class="headline">
                  <div>
                    <h2>{presenter?.name ?? 'Player'} is presenting</h2>
                    <p class="muted" class:away={view.held}>
                      {view.held
                        ? `Waiting for ${presenter?.name ?? 'the presenter'} to reconnect · clock stopped (up to ${awayWords(view.awayMs)})`
                        : 'Guess on your phone'}
                    </p>
                  </div>
                  <Timer left={view.left} total={view.span} paused={view.paused} />
                </div>
                <div class="turn-body">
                  <Clues sentences={view.sentences} />
                  <Guesses guesses={view.guesses} players={view.players} />
                </div>
              </section>
            {/key}
          {:else if view.phase === 'reveal' && view.result}
            <div class="result">
              <Reveal result={view.result} players={view.players} presenter={view.presenter} />
              <Button onclick={skip} tip="Moves on to the next turn immediately">Next</Button>
            </div>
          {:else if view.phase === 'scores' || view.phase === 'over'}
            {@const final = view.phase === 'over'}
            <section class="scores">
              <div class="headline">
                <div>
                  <h2>{final ? 'Final standings' : `Round ${view.round} scores`}</h2>
                  {#if final}<p class="muted">The room solved {view.solved} of {view.total} secrets</p>{/if}
                </div>
                <Timer left={view.left} total={view.span} paused={view.paused} />
              </div>
              <Standings players={view.players} {final} />
              {#if final}
                <div class="controls">
                  <Button onclick={() => { if (!fixed) host.rematch(); }} tip="Back to the lobby with the same players, scores at zero">Lobby</Button>
                  <Button variant="secondary" onclick={askClose} tip="Sends every phone back to the start, after asking">Close</Button>
                </div>
                <Confetti colors={['var(--accent)', 'var(--c-good)', 'var(--c-dial)']} />
              {:else}
                <Button onclick={skip} tip="Moves on immediately">{view.round === 1 ? 'Round 2' : 'Final standings'}</Button>
              {/if}
            </section>
          {/if}
        {:else}
          <p class="muted">{host.link.elsewhere ? ELSEWHERE : 'Opening room…'}</p>
        {/if}
      </TapToFinish>
    </div>
  {/snippet}
</RoomHostShell>

<style>
  .round { color: var(--text-dim); }
  .controls, .headline { display: flex; align-items: center; gap: var(--s-2); }
  .headline { justify-content: space-between; }
  .controls { flex-wrap: wrap; }
  .away { color: var(--c-pass); font-weight: 700; }
  .stage-wrap {
    flex: 1;
    width: min(100%, 1440px);
    margin: 0 auto;
    display: grid;
    justify-items: center;
    align-content: center;
    padding: var(--s-4) 0;
  }
  .progress, .turn, .result, .scores { width: 100%; display: grid; gap: var(--s-3); min-width: 0; }
  .progress, .scores { max-width: 820px; }
  .result { max-width: 860px; --answer-size: clamp(2.7rem, calc(8vw * var(--text-scale)), 6rem); }
  .headline h2 { font-size: clamp(1.6rem, calc(4vw * var(--text-scale)), 3.7rem); overflow-wrap: anywhere; line-height: 1.08; }
  .progress ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap: var(--s-2); }
  .progress li { display: flex; align-items: center; gap: var(--s-2); padding: var(--s-2) var(--s-3); border: 2px solid var(--line); border-radius: var(--r-lg); background: var(--surface); }
  .progress li b { flex: 1; overflow-wrap: anywhere; }
  .progress li span { color: var(--text-dim); }
  .progress li.ready { border-color: var(--accent); }
  .turn { align-self: start; }
  .turn-body { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); align-items: start; gap: var(--s-4); --clue-size: clamp(1.65rem, calc(3.1vw * var(--text-scale)), 3.7rem); --clues-height: 64dvh; --guesses-height: 56dvh; --guess-size: clamp(1rem, calc(1.55vw * var(--text-scale)), 1.55rem); }
  .scores { --standing-size: clamp(1rem, calc(2vw * var(--text-scale)), 1.35rem); }
  .scores .controls { flex-wrap: nowrap; }
  @media (max-width: 760px) { .turn-body { grid-template-columns: 1fr; --clues-height: 50dvh; --guesses-height: 40dvh; } }
</style>
