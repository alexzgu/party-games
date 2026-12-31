<script lang="ts">
  import Face from '../../components/Face.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import Tile from './Tile.svelte';
  import { WIND_HANZI, WIND_NAMES, kindOf, tileHanzi, tileName } from './tiles';
  import type { SeatView, View } from './view';
  import { calloutBanner, calloutForAction } from './voice';

  let { v, left }: { v: View; left: number | null } = $props();

  const base = $derived(v.mySeat ?? 0);
  // Rotate table so `base` sits at bottom; opponents go counter-clockwise: right, top, left.
  const seatAt = (offset: number): SeatView | null =>
    v.seats.length === 4 ? v.seats[(base + offset) % 4] : null;

  const bottomSeat = $derived(seatAt(0));
  const rightSeat = $derived(seatAt(1));
  const topSeat = $derived(seatAt(2));
  const leftSeat = $derived(seatAt(3));

  const activeSeat = $derived(v.seats[v.turn] ?? null);

  const spotlight = $derived.by(() => {
    if (v.pending) {
      const from = v.seats[v.pending.from];
      return {
        tile: v.pending.tile,
        by: from?.name ?? 'Player',
        tag: v.pending.robKong ? 'Added Kong' : 'Discard',
        live: true,
      };
    }
    const last = v.discardPool.at(-1);
    if (!last) return null;
    return {
      tile: last.tile,
      by: v.seats[last.seat]?.name ?? 'Player',
      tag: 'Last discard',
      live: false,
    };
  });

  const banner = $derived.by(() => {
    const act = v.lastAction;
    if (!act) return null;
    const call = calloutForAction(act.kind);
    if (!call) return null;
    return {
      id: act.id,
      who: act.name,
      text: calloutBanner(call),
      win: call === 'win' || call === 'tsumo' || call === 'robKong',
    };
  });
</script>

{#snippet seatBox(s: SeatView | null, pos: 'top' | 'left' | 'right' | 'bottom')}
  {#if s}
    {@const active = v.phase === 'discard' && v.turn === s.seat}
    {@const me = v.mySeat === s.seat}
    <div class="seat {pos}" class:active class:me class:offline={!s.online}>
      <div class="seat-head">
        <span class="wind" class:dealer={s.isDealer} title="{WIND_NAMES[s.seatWind]} Wind{s.isDealer ? ' (Dealer)' : ''}">
          {WIND_HANZI[s.seatWind]}{#if s.isDealer}<span class="crown" aria-label="Dealer">👑</span>{/if}
        </span>
        <span class="sname">
          <Face name={s.name} />{s.name}{#if me} <em class="you-tag">You</em>{/if}
        </span>
      </div>

      <div class="seat-meta">
        <span class="tile-count" title="{s.handCount} concealed tiles">
          <span class="mini-back" aria-hidden="true"></span>
          <span>{s.handCount}</span>
        </span>
        {#if s.isBot}
          <span class="pill">Bot</span>
        {:else if !s.online}
          <span class="pill off">Away</span>
        {/if}
        {#if active}
          <span class="pill turn">Turn</span>
        {/if}
        <span class="sscore">{s.score}</span>
      </div>

      {#if s.melds.length > 0}
        <div class="melds" aria-label="{s.name}'s melds">
          {#each s.melds as m, mi (`${s.seat}-m${mi}`)}
            <div class="meld" class:ckong={m.kind === 'ckong'}>
              {#each m.tiles as t, ti (`${s.seat}-m${mi}-t${ti}`)}
                {@const faceDown = t < 0 || (m.kind === 'ckong' && (ti === 0 || ti === 3))}
                <Tile tile={faceDown ? 0 : t} size="xs" back={faceDown} labeled={v.settings.labels} />
              {/each}
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
{/snippet}

<section class="felt" aria-label="Mahjong table">
  <div class="status-bar">
    <div class="status-pills">
      <span class="stat wind-pill">
        <b>{WIND_HANZI[v.roundWind]}</b> {WIND_NAMES[v.roundWind]} Round
      </span>
      <span class="stat">Hand <b>{v.handIndex + 1}/{v.totalHands}</b></span>
      <span class="stat">Wall <b>{v.wallLeft}</b></span>
      {#if v.settings.minFan > 0}
        <span class="stat">{v.settings.minFan}+ Fan</span>
      {/if}
    </div>

    <div class="status-right">
      {#if activeSeat && v.phase === 'discard'}
        <span class="turn-pill">{activeSeat.seat === v.mySeat ? 'Your turn' : `${activeSeat.name}’s turn`}</span>
      {:else if v.phase === 'claim'}
        <span class="turn-pill claim">Claim window</span>
      {/if}
      {#if v.total !== null && left !== null}
        <Timer {left} total={v.total} paused={v.paused} size={46} />
      {/if}
    </div>
  </div>

  <div class="board">
    <div class="opponents">
      {@render seatBox(leftSeat, 'left')}
      {@render seatBox(topSeat, 'top')}
      {@render seatBox(rightSeat, 'right')}
    </div>

    <div class="center">
      {#if banner}
        {#key banner.id}
          <div class="callout-banner" class:win={banner.win} role="status" aria-live="polite">
            <span class="cb-who">{banner.who}</span>
            <strong>{banner.text}</strong>
          </div>
        {/key}
      {/if}

      <div class="center-row">
        <div class="spotlight">
          {#if spotlight}
            <Tile tile={spotlight.tile} size="lg" fresh={true} labeled={v.settings.labels} />
            <div class="spot-info">
              <span class="spot-tag" class:live={spotlight.live}>{spotlight.tag}</span>
              <strong class="spot-tile">{tileName(kindOf(spotlight.tile))} · {tileHanzi(kindOf(spotlight.tile))}</strong>
              <span class="spot-by">by {spotlight.by}</span>
            </div>
          {:else}
            <div class="spot-empty">
              <span class="spot-tile">Opening deal</span>
              <span class="spot-by">Waiting for first discard…</span>
            </div>
          {/if}
        </div>

        <div class="pool-wrap">
          <div class="pool-head">
            <span>Discards ({v.discardPool.length})</span>
          </div>
          <div class="pool" aria-label="Discard pool">
            {#each v.discardPool as d, i (`dp-${i}-${d.tile}`)}
              <Tile
                tile={d.tile}
                size="xs"
                labeled={v.settings.labels}
                fresh={!v.pending && i === v.discardPool.length - 1}
              />
            {:else}
              <span class="pool-none">No discards yet</span>
            {/each}
          </div>
        </div>
      </div>
    </div>

    <div class="bottom-row">
      {@render seatBox(bottomSeat, 'bottom')}
    </div>
  </div>
</section>

<style>
  .felt {
    display: grid;
    gap: var(--s-2);
    padding: var(--s-3);
    border-radius: var(--r-lg);
    background:
      radial-gradient(ellipse at 50% 42%, color-mix(in srgb, var(--felt-mahjong) 84%, #2ca574), var(--felt-mahjong) 68%, #0a2d22 100%);
    border: 3px solid var(--felt-rim-2);
    box-shadow:
      inset 0 0 0 1px rgb(255 255 255 / 0.12),
      inset 0 10px 28px rgb(0 0 0 / 0.28),
      var(--shadow);
    color: var(--felt-text);
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
  }

  .status-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    flex-wrap: wrap;
  }
  .status-pills {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s-1);
    align-items: center;
  }
  .stat {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 9px;
    border-radius: var(--r-pill);
    background: var(--felt-chip);
    color: var(--felt-dim);
    font-size: 0.82rem;
    font-weight: 600;
  }
  .stat b { color: var(--felt-text); font-family: var(--font-display); }
  .wind-pill b { color: var(--felt-turn); font-size: 0.95rem; }

  .status-right {
    display: flex;
    align-items: center;
    gap: var(--s-2);
  }
  .turn-pill {
    padding: 4px 10px;
    border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--felt-turn) 20%, var(--felt-chip));
    border: 1px solid color-mix(in srgb, var(--felt-turn) 55%, transparent);
    color: var(--felt-turn);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.84rem;
    white-space: nowrap;
  }
  .turn-pill.claim {
    background: color-mix(in srgb, var(--c-pass) 28%, var(--felt-chip));
    border-color: var(--c-pass);
    color: #fff3d1;
  }

  .board {
    display: grid;
    gap: var(--s-2);
    min-width: 0;
  }

  .opponents {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--s-2);
    min-width: 0;
  }

  .seat {
    display: grid;
    gap: 4px;
    padding: var(--s-2);
    border-radius: var(--r-md);
    background: rgb(11 22 18 / 0.56);
    border: 1.5px solid rgb(255 255 255 / 0.12);
    min-width: 0;
    transition: border-color var(--dur-fast) ease, box-shadow var(--dur-fast) ease;
  }
  .seat.active {
    border-color: var(--felt-turn);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--felt-turn) 50%, transparent);
  }
  .seat.me {
    background: rgb(14 34 27 / 0.72);
  }
  .seat.offline { opacity: 0.72; }

  .seat-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .wind {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 1px 6px;
    border-radius: var(--r-sm);
    background: rgb(255 255 255 / 0.12);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.85rem;
    color: var(--felt-text);
  }
  .wind.dealer {
    background: color-mix(in srgb, var(--felt-turn) 28%, rgb(0 0 0 / 0.35));
    color: var(--felt-turn);
  }
  .crown { font-size: 0.8rem; }

  .sname {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 700;
    font-size: 0.86rem;
  }
  .you-tag {
    font-style: normal;
    color: var(--felt-turn);
    font-size: 0.8rem;
  }
  .sscore {
    flex: none;
    margin-left: auto;
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.88rem;
    color: var(--felt-turn);
    font-variant-numeric: tabular-nums;
  }

  .seat-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    font-size: 0.8rem;
    color: var(--felt-dim);
  }
  .tile-count {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-weight: 700;
  }
  .mini-back {
    width: 11px;
    height: 15px;
    border-radius: 2px;
    background: linear-gradient(160deg, var(--tile-back-hi), var(--tile-back));
    border: 1px solid rgb(255 255 255 / 0.25);
    display: inline-block;
  }
  .pill {
    padding: 1px 6px;
    border-radius: var(--r-pill);
    background: rgb(255 255 255 / 0.12);
    font-size: 0.8rem;
    font-weight: 700;
    line-height: 1.2;
  }
  .pill.turn {
    background: var(--felt-turn);
    color: #17141f;
  }
  .pill.off {
    background: color-mix(in srgb, var(--c-bad) 35%, rgb(0 0 0 / 0.4));
    color: #ffd8df;
  }

  .melds {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding-top: 2px;
  }
  .meld {
    display: inline-flex;
    gap: 2px;
    padding: 2px 4px;
    border-radius: 6px;
    background: rgb(0 0 0 / 0.24);
  }

  .center {
    display: grid;
    gap: var(--s-2);
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    background: rgb(6 24 18 / 0.48);
    border: 1px solid rgb(255 255 255 / 0.1);
    min-width: 0;
  }

  .callout-banner {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--s-2);
    padding: var(--s-1) var(--s-3);
    border-radius: var(--r-pill);
    background: linear-gradient(90deg, color-mix(in srgb, var(--c-mahjong) 32%, #0c261d), color-mix(in srgb, var(--c-gold) 28%, #0c261d));
    border: 1.5px solid color-mix(in srgb, var(--felt-turn) 75%, transparent);
    animation: callPop 280ms var(--ease-spring);
  }
  .callout-banner.win {
    background: linear-gradient(90deg, color-mix(in srgb, var(--c-gold) 45%, #3d2406), color-mix(in srgb, var(--c-mahjong) 40%, #093022));
    border-color: var(--c-gold);
  }
  .cb-who {
    font-size: 0.86rem;
    font-weight: 700;
    color: var(--felt-dim);
  }
  .callout-banner strong {
    font-family: var(--font-display);
    font-size: 1.15rem;
    color: var(--felt-turn);
    letter-spacing: 0.02em;
  }

  .center-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: var(--s-3);
    align-items: center;
    min-width: 0;
  }

  .spotlight {
    display: flex;
    align-items: center;
    gap: var(--s-2);
    min-width: 0;
  }
  .spot-info, .spot-empty {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .spot-tag {
    font-size: 0.8rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--felt-dim);
  }
  .spot-tag.live { color: var(--felt-turn); }
  .spot-tile {
    font-family: var(--font-display);
    font-size: 0.96rem;
    color: var(--felt-text);
  }
  .spot-by {
    font-size: 0.82rem;
    color: var(--felt-dim);
  }

  .pool-wrap {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .pool-head {
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--felt-dim);
  }
  .pool {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    align-items: center;
    max-height: 112px;
    overflow-y: auto;
    padding: 2px 0;
  }
  .pool-none {
    font-size: 0.84rem;
    color: var(--felt-dim);
    opacity: 0.8;
  }

  .bottom-row { min-width: 0; }

  @keyframes callPop {
    0% { transform: scale(0.86); opacity: 0.3; }
    100% { transform: scale(1); opacity: 1; }
  }

  @media (max-width: 600px) {
    .felt { padding: var(--s-2); }
    .opponents { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; }
    .opponents .seat { overflow: hidden; }
    .opponents .melds { --tile-w: 18px; gap: 4px; max-width: 100%; }
    .opponents .meld { gap: 1.5px; padding: 2px 3px; }
    .seat { padding: 6px; }
    .seat-head { gap: 4px; }
    .seat-meta { gap: 4px; }
    .center-row { grid-template-columns: 1fr; gap: var(--s-2); }
    .pool { max-height: 82px; }
  }

  @media (prefers-reduced-motion: reduce) {
    .callout-banner { animation: none; }
  }
</style>
