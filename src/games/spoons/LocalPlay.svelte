<script lang="ts">
  import Face from '../../components/Face.svelte';
  import { untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import { cardName, type Card } from '../../lib/cards/deck';
  import { haptic } from '../../lib/haptics';
  import { sfx } from '../../lib/sound';
  import { roundStatus } from './labels';
  import Standings from './Standings.svelte';
  import type { PlayerView } from './view';

  // Shared mobile-first player view for both a remote Phone and the room creator's Host device.
  let { v, pid, remaining, refusals, onpass, ongrab, onnext, onagain, onclose, showHostEnd = false }: {
    v: PlayerView;
    pid: string;
    remaining: number | null;
    refusals: number;
    onpass: (card: Card) => void;
    ongrab: (open: boolean, dt?: number) => void;
    onnext?: () => void;
    onagain?: () => void;
    onclose?: () => void;
    showHostEnd?: boolean;
  } = $props();

  const BEAT_LOCK_MS = 250;

  let pendingPass = $state<{ key: string; card: string } | null>(null);
  let pendingGrab = $state<string | null>(null);
  let beatLocked = $state(false);
  let grabOpenedAt = $state(0);

  const me = $derived(v.players.find((p) => p.pid === pid));
  const nameOf = (id: string | null) => (id ? v.players.find((p) => p.pid === id)?.name ?? 'Player' : '');
  const shortName = (n: string) => n.split(' ').find((w) => /[\p{L}\p{N}]/u.test(w)) ?? n;

  const beatKey = $derived(`${v.id}:${v.round}:${v.deal}:${v.beat}`);
  const roundKey = $derived(`${v.id}:${v.round}:${v.deal}`);
  const grabKey = $derived(`${roundKey}:${v.phase}`);
  const activeSeats = $derived(v.players.filter((p) => !p.out && !p.watching));
  const lockedCount = $derived(activeSeats.filter((p) => p.locked).length);
  const hand = $derived(v.you?.hand ?? []);
  const lockedCard = $derived(v.you?.picked ?? (pendingPass?.key === beatKey ? pendingPass.card : null));
  const myRank = $derived(me?.grabOrder ?? null);
  const claimed = $derived(!!v.you?.grabbed || pendingGrab === grabKey);
  const canOpen = $derived(v.phase === 'passing' && !!v.you?.canOpen && !v.paused && !claimed);
  const canGrabNow = $derived(v.phase === 'grab' && !!v.you && !v.paused && !claimed);
  const grabEnabled = $derived(canOpen || canGrabNow);
  const canTapCard = $derived(v.phase === 'passing' && !!v.you && !v.paused && lockedCard === null && !beatLocked);

  const spoonSlots = $derived(Array.from({ length: v.spoons }, (_, i) => {
    const rank = i + 1;
    const holder = v.players.find((p) => p.grabOrder === rank) ?? null;
    return { rank, holder };
  }));

  // Reset optimistic state when the host refuses a move.
  $effect(() => {
    if (refusals) {
      untrack(() => {
        pendingPass = null;
        pendingGrab = null;
      });
    }
  });

  // Brief ~250ms tap lock right after cards rotate so a double-tap never passes a newly received card.
  let seenBeat = '';
  $effect(() => {
    const key = beatKey;
    const isPassing = v.phase === 'passing';
    let timer: ReturnType<typeof setTimeout> | undefined;
    untrack(() => {
      if (seenBeat && seenBeat !== key) {
        pendingPass = null;
        if (isPassing) {
          beatLocked = true;
          timer = setTimeout(() => { beatLocked = false; }, BEAT_LOCK_MS);
        } else {
          beatLocked = false;
        }
      }
      seenBeat = key;
    });
    return () => { if (timer) clearTimeout(timer); };
  });

  // Clear optimistic grab when a new round/deal starts.
  let seenRound = '';
  $effect(() => {
    const key = roundKey;
    untrack(() => {
      if (seenRound && seenRound !== key) pendingGrab = null;
      seenRound = key;
    });
  });

  // Track when the grab phase opens for advisory reaction timing and fire alert cues.
  let alertGrabKey = '';
  $effect(() => {
    if (v.phase !== 'grab') {
      untrack(() => { grabOpenedAt = 0; });
      return;
    }
    const key = `${roundKey}:${v.at}`;
    if (key === alertGrabKey) return;
    alertGrabKey = key;
    untrack(() => {
      grabOpenedAt = Date.now();
      if (!v.you?.grabbed) {
        haptic.end();
        sfx.warn();
      }
    });
  });

  // Celebratory cue when player hits 4 of a kind while passing.
  let alertFourKey = '';
  $effect(() => {
    if (!canOpen) return;
    const key = `${beatKey}:four`;
    if (key === alertFourKey) return;
    alertFourKey = key;
    untrack(() => {
      haptic.correct();
      sfx.go();
    });
  });

  function tapCard(card: Card) {
    if (!canTapCard) return;
    sfx.tap();
    haptic.light();
    pendingPass = { key: beatKey, card: String(card) };
    onpass(card);
  }

  function tapGrab() {
    if (!grabEnabled) return;
    sfx.correct();
    haptic.correct();
    const open = v.phase === 'passing';
    pendingGrab = grabKey;
    const dt = !open && grabOpenedAt > 0 ? Math.max(0, Math.round(Date.now() - grabOpenedAt)) : undefined;
    ongrab(open, dt);
  }
</script>

<main class="play" inert={v.paused}>
  <div class="me">
    <p>
      {#if me}
        <b><Face name={me.name} />{me.name}</b>
        {#if v.hostPid === pid}<span class="badge">Host</span>{/if}
        <span>·</span>
      {/if}
      <span>
        {#if v.phase === 'over'}Game over
        {:else}Rd {v.round}/{v.rounds}{#if me} · 🥄 {me.score}{#if me.letters} · <em class="me-letters">{me.letters}</em>{/if}{/if}{/if}
      </span>
    </p>
    <Timer left={remaining} total={v.total} paused={v.paused} size={40} />
  </div>

  {#if v.phase === 'over'}
    <Standings {v} you={pid} />
    {#if showHostEnd && onagain}
      <div class="end">
        <Button size="lg" onclick={onagain}>Play again</Button>
        {#if onclose}<Button variant="ghost" onclick={onclose}>Close room</Button>{/if}
      </div>
    {/if}
  {:else if v.phase === 'result' && v.lastRound}
    {@const res = v.lastRound}
    <section class="result-card">
      <div class="res-head">
        {#if res.opener}
          <h2><span class="who">{nameOf(res.opener)}</span> hit 4 of a kind!</h2>
        {:else}
          <h2>Time ran out — grab race!</h2>
        {/if}
        {#if res.revealed?.length}
          <div class="reveal-cards" aria-label="{nameOf(res.opener)}'s winning hand">
            {#each res.revealed as card (card)}
              <PlayingCard {card} size="md" />
            {/each}
          </div>
        {/if}
      </div>
      {#if myRank !== null}
        <p class="outcome good" role="status">🥄 You grabbed spoon #{myRank}! (+1)</p>
      {:else if res.losers.includes(pid)}
        <p class="outcome bad" role="status">Missed a spoon! {#if me?.letters}Now at <b>{me.letters}</b>.{/if}</p>
      {/if}
      <div class="res-lists">
        {#if res.grabs.length}
          <div class="res-box">
            <h3>Claimed</h3>
            <ol>
              {#each res.grabs as c (c.pid)}
                <li class:you-row={c.pid === pid}><span class="rank">#{c.rank}</span><b><Face name={nameOf(c.pid)} />{nameOf(c.pid)}</b></li>
              {/each}
            </ol>
          </div>
        {/if}
        {#if res.losers.length}
          <div class="res-box miss-box">
            <h3>Missed</h3>
            <ul>
              {#each res.losers as lpid (lpid)}
                {@const seat = v.players.find((p) => p.pid === lpid)}
                <li class:you-row={lpid === pid}><b><Face name={nameOf(lpid)} />{nameOf(lpid)}</b>{#if seat?.letters}<span class="letters">{seat.letters}</span>{/if}</li>
              {/each}
            </ul>
          </div>
        {/if}
      </div>
      <p class="muted center">
        {v.round < v.rounds ? 'Next round starts in a moment.' : 'Final standings in a moment.'}
        {#if onnext} <button type="button" class="link" onclick={onnext}>Continue now</button>{/if}
      </p>
    </section>
  {:else}
    <div class="live-wrap">
      <section class="spoon-bar" class:hot={v.phase === 'grab'} aria-label="Spoons on the table">
        <ul class="spoons">
          {#each spoonSlots as slot (slot.rank)}
            <li class:claimed={slot.holder !== null} class:mine={slot.holder?.pid === pid} class:open-hot={v.phase === 'grab' && slot.holder === null}>
              <span class="sp-icon" aria-hidden="true">🥄</span>
              {#if slot.holder}
                <span class="sp-name">#{slot.rank} {shortName(slot.holder.name)}</span>
              {:else}
                <span class="sp-open">#{slot.rank}</span>
              {/if}
            </li>
          {/each}
        </ul>
      </section>

      <div class="status-row" role="status">
        {#if me?.watching}
          <p class="status-main">Watching this round</p>
          <p class="status-sub">You’ll be dealt in when the next round starts.</p>
        {:else if v.phase === 'grab'}
          <p class="status-main hot-txt">{claimed ? (myRank ? `Safe! Spoon #${myRank}` : 'Claiming spoon…') : 'GRAB A SPOON!'}</p>
          <p class="status-sub">{v.opener ? `${nameOf(v.opener)} hit four of a kind!` : 'Beat limit reached — race for a spoon!'}</p>
        {:else if canOpen}
          <p class="status-main hot-txt">Four of a kind!</p>
          <p class="status-sub">Tap the spoon button below to open the grab!</p>
        {:else if lockedCard !== null}
          <p class="status-main">Card locked to pass →</p>
          <p class="status-sub">{lockedCount} of {activeSeats.length} players ready · Beat {v.beat + 1}</p>
        {:else}
          <p class="status-main">{roundStatus(v)}</p>
          <p class="status-sub">Pass 1 card clockwise · {lockedCount}/{activeSeats.length} ready</p>
        {/if}
      </div>

      {#if v.you}
        <div class="hand-row" role="group" aria-label="Your 4 cards">
          {#each hand as card (card)}
            {@const isLocked = lockedCard === String(card)}
            <button
              type="button"
              class="card-btn"
              class:picked={isLocked}
              class:dimmed={lockedCard !== null && !isLocked && v.phase === 'passing'}
              disabled={!canTapCard}
              aria-pressed={isLocked}
              aria-label="{cardName(card)}{isLocked ? ', locked to pass clockwise' : ''}"
              onclick={() => tapCard(card)}
            >
              <span class="pass-tag" class:visible={isLocked} aria-hidden={!isLocked}>Passing →</span>
              <PlayingCard {card} size="lg" named={false} />
            </button>
          {/each}
        </div>
      {/if}

      <div class="grab-dock">
        <button
          type="button"
          class="grab-btn"
          class:can-open={canOpen}
          class:grab-hot={canGrabNow}
          class:grab-done={claimed}
          disabled={!grabEnabled}
          onclick={tapGrab}
        >
          {#if claimed}
            <span>🥄 {myRank !== null ? `Claimed #${myRank}!` : 'Claiming…'}</span>
          {:else if canGrabNow}
            <span>🥄 GRAB NOW!</span>
          {:else if canOpen}
            <span>🥄 Grab a spoon!</span>
          {:else}
            <span>🥄 Spoons · {v.spoons} on table</span>
            <small>Get 4 of a kind or wait for the grab</small>
          {/if}
        </button>
      </div>
    </div>
  {/if}
</main>

<style>
  .play {
    width: min(100%, 640px);
    margin: 0 auto;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: var(--s-2);
    padding-bottom: var(--s-2);
  }
  .me { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); color: var(--text-dim); }
  .me p { display: flex; align-items: center; gap: 5px; min-width: 0; flex-wrap: wrap; margin: 0; font-size: 0.92rem; }
  .me b { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--accent); font-family: var(--font-display); }
  .me-letters { font-style: normal; font-family: var(--font-display); font-weight: 800; letter-spacing: 0.08em; color: var(--bad-ink); }
  .badge {
    font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem);
    font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em;
    padding: 2px 6px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--accent) 22%, var(--surface)); color: var(--accent);
  }

  .live-wrap {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: var(--s-2);
  }

  .spoon-bar {
    padding: var(--s-2);
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    border: 1.5px solid var(--line);
  }
  .spoon-bar.hot {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, var(--bg-sunk));
  }
  .spoons {
    list-style: none; margin: 0; padding: 0;
    display: flex; flex-wrap: wrap; justify-content: center; gap: 6px;
  }
  .spoons li {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 4px 10px; border-radius: var(--r-pill);
    background: var(--surface); border: 1.5px solid var(--line-strong);
    font-size: 0.85rem; font-weight: 700;
  }
  .spoons li.open-hot { border-color: var(--accent); color: var(--accent); }
  .spoons li.claimed { border-color: var(--c-good); background: color-mix(in srgb, var(--c-good) 14%, var(--surface)); }
  .spoons li.mine { border-color: var(--c-good); background: color-mix(in srgb, var(--c-good) 26%, var(--surface)); }
  .sp-icon { line-height: 1; }
  .sp-open { color: var(--text-dim); }
  .open-hot .sp-open { color: var(--accent); font-weight: 800; }
  .sp-name { color: var(--text); max-width: 11ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .status-row {
    min-height: 3.1rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 2px;
  }
  .status-main { margin: 0; font-family: var(--font-display); font-weight: 800; font-size: 1.15rem; line-height: 1.2; }
  .status-main.hot-txt { color: var(--accent); }
  .status-sub { margin: 0; color: var(--text-dim); font-size: 0.88rem; line-height: 1.25; }

  /* Four crisp cards in one non-scrolling row, safe down to 360px. */
  .hand-row {
    --card-w-lg: min(76px, calc((100vw - var(--safe-left) - var(--safe-right) - 56px) / 4));
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
    align-items: end;
    justify-items: center;
    padding: var(--s-2) 0;
  }
  .card-btn, .grab-btn { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  .card-btn {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
    transition: transform var(--dur-fast) var(--ease-out), opacity var(--dur-fast) ease;
  }
  .card-btn:disabled { cursor: default; }
  .card-btn:active:not(:disabled) { transform: translateY(-4px) scale(0.97); }
  .card-btn.picked { transform: translateY(-10px); }
  .card-btn.picked :global(.card) {
    box-shadow: 0 0 0 3px var(--accent), 0 8px 18px color-mix(in srgb, var(--shade) 45%, transparent);
  }
  .card-btn.dimmed { opacity: 0.62; }
  .pass-tag {
    visibility: hidden;
    display: inline-block;
    padding: 2px 6px;
    border-radius: var(--r-pill);
    background: var(--accent);
    color: var(--on-accent);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem);
    line-height: 1.15;
    white-space: nowrap;
  }
  .pass-tag.visible { visibility: visible; }

  /* Anchored bottom grab button — never shifts vertical position between passing and grab. */
  .grab-dock {
    background: var(--bg);
    margin-top: auto;
    position: sticky;
    bottom: calc(var(--safe-bottom) + var(--s-2));
    padding-top: var(--s-2);
  }
  .grab-btn {
    width: 100%;
    min-height: var(--tap-xxl);
    padding: var(--s-2) var(--s-4);
    border-radius: var(--r-lg);
    border: 2px solid var(--line-strong);
    background: var(--surface);
    color: var(--text-dim);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 1.25rem;
    line-height: 1.15;
    cursor: pointer;
    touch-action: manipulation;
    transition: transform var(--dur-fast) var(--ease-out), background var(--dur-fast) ease, border-color var(--dur-fast) ease;
  }
  .grab-btn small { font-family: var(--font-body); font-size: 0.82rem; font-weight: 600; opacity: 0.85; }
  .grab-btn:disabled { cursor: default; }
  .grab-btn:active:not(:disabled) { transform: scale(0.97); }
  .grab-btn.can-open,
  .grab-btn.grab-hot {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
    font-size: 1.4rem;
    box-shadow: 0 6px 24px color-mix(in srgb, var(--accent) calc(45% * var(--glow)), transparent);
    animation: spoon-pulse 1.1s ease-in-out infinite;
  }
  .grab-btn.grab-hot {
    background: var(--c-bad);
    border-color: var(--c-bad);
    color: #ffffff;
    box-shadow: 0 6px 28px color-mix(in srgb, var(--c-bad) calc(55% * var(--glow)), transparent);
  }
  .grab-btn.grab-done {
    background: color-mix(in srgb, var(--c-good) 22%, var(--surface));
    border-color: var(--c-good);
    color: var(--text);
    animation: none;
  }

  @keyframes spoon-pulse {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(1.025); }
  }
  @media (prefers-reduced-motion: reduce) {
    .grab-btn.can-open, .grab-btn.grab-hot { animation: none; }
  }

  .result-card { display: grid; gap: var(--s-3); padding: var(--s-3); border-radius: var(--r-lg); background: var(--bg-sunk); border: 1.5px solid var(--line); }
  .res-head { display: grid; gap: var(--s-2); justify-items: center; text-align: center; }
  .res-head h2 { margin: 0; font-size: 1.25rem; }
  .who { color: var(--accent); }
  .reveal-cards { display: flex; justify-content: center; gap: 6px; flex-wrap: wrap; }
  .outcome { margin: 0; text-align: center; font-weight: 800; padding: var(--s-2) var(--s-3); border-radius: var(--r-md); }
  .outcome.good { background: color-mix(in srgb, var(--c-good) 18%, var(--surface)); color: var(--text); }
  .outcome.bad { background: color-mix(in srgb, var(--c-bad) 18%, var(--surface)); color: var(--on-danger); }
  .res-lists { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: var(--s-2); }
  .res-box { display: grid; gap: var(--s-1); align-content: start; padding: var(--s-2) var(--s-3); border-radius: var(--r-md); background: var(--surface); }
  .res-box h3 { margin: 0; font-size: 0.88rem; color: var(--text-dim); }
  .res-box ol, .res-box ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
  .res-box li { display: flex; align-items: center; gap: 6px; font-size: 0.94rem; }
  .you-row b { color: var(--accent); }
  .rank { color: var(--accent); font-weight: 800; min-width: 1.8em; }
  .miss-box { border: 1.5px solid color-mix(in srgb, var(--c-bad) 35%, var(--line)); }
  .letters { margin-left: auto; font-family: var(--font-display); font-weight: 800; letter-spacing: 0.1em; color: var(--bad-ink); font-size: 0.88rem; }
  .center { text-align: center; margin: 0; font-size: 0.9rem; }
  .link { min-height: var(--tap-min); border: 0; background: none; color: var(--accent); font-weight: 700; text-decoration: underline; }
  .end { display: flex; flex-direction: column; gap: var(--s-2); margin-top: var(--s-2); }
</style>
