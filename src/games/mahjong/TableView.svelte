<script lang="ts">
  import Felt from '../../components/cards/Felt.svelte';
  import Avatar from '../../components/room/Avatar.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import { comeFrom, spot } from '../../lib/cards/fly';
  import { keepPlaces } from '../../lib/cards/places.svelte';
  import Tile from './Tile.svelte';
  import { WIND_HANZI, WIND_NAMES, kindOf, tileName, type TileId } from './tiles';
  import type { SeatView, View } from './view';

  let { v, left }: { v: View; left: number | null } = $props();

  keepPlaces(() => v);

  const base = $derived(v.mySeat ?? 0);
  const seated = $derived(!v.spectator && v.mySeat !== null);
  const myActiveTurn = $derived(
    v.myTurn || (v.phase === 'claim' && v.claimOptions !== null && v.myClaim === null),
  );

  // Rotate table so `base` sits at bottom; counter-clockwise: right, top, left.
  const seatAt = (offset: number): SeatView | null =>
    v.seats.length === 4 ? v.seats[(base + offset) % 4] : null;

  const bottomSeat = $derived(seatAt(0));
  const rightSeat = $derived(seatAt(1));
  const topSeat = $derived(seatAt(2));
  const leftSeat = $derived(seatAt(3));

  const activeSeat = $derived(v.seats[v.turn] ?? null);

  const turnDir = $derived.by((): 'bottom' | 'right' | 'top' | 'left' | null => {
    if (v.phase !== 'discard' || v.seats.length !== 4) return null;
    const offset = (v.turn - base + 4) % 4;
    if (offset === 0) return 'bottom';
    if (offset === 1) return 'right';
    if (offset === 2) return 'top';
    return 'left';
  });

  // Single latest discard across the whole table.
  // Note: during 'claim' phase, logic.ts holds the pending discard in v.pending
  // before pushing it to s.discards / v.discardPool.
  const latestDiscard = $derived.by((): { seat: number; tile: TileId } | null => {
    if (v.pending && !v.pending.robKong) {
      return { seat: v.pending.from, tile: v.pending.tile };
    }
    const last = v.discardPool.at(-1);
    return last ? { seat: last.seat, tile: last.tile } : null;
  });

  function riverOf(s: SeatView): TileId[] {
    if (
      v.pending &&
      !v.pending.robKong &&
      v.pending.from === s.seat &&
      !s.discards.includes(v.pending.tile)
    ) {
      return [...s.discards, v.pending.tile];
    }
    return s.discards;
  }

  function isLatest(s: SeatView, tile: TileId, idx: number, len: number): boolean {
    return (
      latestDiscard !== null &&
      latestDiscard.seat === s.seat &&
      latestDiscard.tile === tile &&
      idx === len - 1
    );
  }

  const anyDiscards = $derived(
    (v.pending !== null && !v.pending.robKong) || v.discardPool.length > 0,
  );
</script>

{#snippet meldRow(s: SeatView, compact = false)}
  {#if s.melds.length > 0}
    <div class="melds" class:compact aria-label="{s.name}'s melds">
      {#each s.melds as m, mi (`${s.seat}-m${mi}`)}
        <div class="meld" class:ckong={m.kind === 'ckong'}>
          {#each m.tiles as t, ti (`${s.seat}-m${mi}-t${ti}`)}
            {@const faceDown = t < 0 || (m.kind === 'ckong' && (ti === 0 || ti === 3))}
            <span
              class="meld-tile"
              use:comeFrom={{ from: [`tile:${t}`, `seat:${m.from ?? s.seat}`, `seat:${s.seat}`], i: ti }}
            >
              <Tile
                tile={faceDown ? 0 : t}
                size="xs"
                pose="flat"
                back={faceDown}
                labeled={v.settings.labels}
              />
            </span>
          {/each}
        </div>
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet seatCard(s: SeatView | null, pos: 'top' | 'left' | 'right' | 'bottom')}
  {#if s}
    {@const active = v.phase === 'discard' && v.turn === s.seat}
    {@const me = v.mySeat === s.seat}
    {@const upwind = pos === 'left' && v.mySeat !== null}
    <div
      class="seat {pos}"
      class:active
      class:me
      class:offline={!s.online}
      class:seated-bottom={pos === 'bottom' && seated}
      class:no-melds={s.melds.length === 0}
      use:spot={`seat:${s.seat}`}
    >
      <div class="seat-main">
        <div class="seat-head">
          <Avatar name={s.name} color={s.seat} size={32} dim={!s.online} />
          <div class="seat-id">
            <div class="name-row">
              <span class="sname">{s.name}</span>
              {#if me}<em class="you-tag">You</em>{/if}
            </div>
            <div class="badge-row">
              <span
                class="wind"
                class:dealer={s.isDealer}
                title="{WIND_NAMES[s.seatWind]} Wind{s.isDealer ? ' (Dealer)' : ''}"
              >
                {WIND_HANZI[s.seatWind]}{#if s.isDealer}<span class="dealer-mark" aria-label="Dealer">莊</span>{/if}
              </span>
              <span class="sscore">{s.score}</span>
              <span class="tile-count" title="{s.handCount} concealed tiles">
                <span class="mini-back" aria-hidden="true"></span>{s.handCount}
              </span>
              {#if s.tenpai}
                <span class="pill tenpai" title="Ready (Tenpai) — one tile away from Mahjong">叫糊</span>
              {/if}
              {#if upwind}
                <span class="pill upwind" title="Upwind — Chow source">上家</span>
              {/if}
              {#if s.isBot}
                <span class="pill subtle">Bot</span>
              {:else if !s.online}
                <span class="pill off">Away</span>
              {/if}
            </div>
          </div>
        </div>

        {@render meldRow(s)}
      </div>

      {#if pos === 'bottom' && seated && s.melds.length > 0}
        <div class="self-melds-mobile">
          <span class="sm-label">Your melds</span>
          {@render meldRow(s, true)}
        </div>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet river(s: SeatView | null, pos: 'top' | 'left' | 'right' | 'bottom')}
  {#if s}
    {@const tiles = riverOf(s)}
    <div class="river r-{pos}" class:empty={tiles.length === 0} aria-label="{s.name}'s discards">
      <div class="river-tag">
        <span class="rt-wind" class:dealer={s.isDealer}>{WIND_HANZI[s.seatWind]}</span>
        <span class="rt-name">{v.mySeat === s.seat ? 'You' : s.name}</span>
      </div>
      {#if tiles.length > 0}
        <div class="river-tiles">
          {#each tiles as t, i (`${s.seat}-d-${i}-${t}`)}
            {@const latest = isLatest(s, t, i, tiles.length)}
            <span
              class="discard-item"
              class:latest
              use:spot={`tile:${t}`}
              use:comeFrom={{ from: [`tile:${t}`, `seat:${s.seat}`] }}
            >
              <Tile
                tile={t}
                size="xs"
                pose="flat"
                labeled={v.settings.labels}
                tip={latest ? `Latest discard: ${tileName(kindOf(t))} by ${s.name}` : `${tileName(kindOf(t))} by ${s.name}`}
              />
            </span>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
{/snippet}

<div class="mj-felt" class:has-self-melds={seated && (bottomSeat?.melds.length ?? 0) > 0}>
  <Felt game="mahjong" glow={myActiveTurn} label="Mahjong table">
    <div class="mj-board">
      {@render seatCard(leftSeat, 'left')}
      {@render seatCard(topSeat, 'top')}
      {@render seatCard(rightSeat, 'right')}

      <div class="well">
        <div class="compass" data-turn={turnDir ?? undefined} class:claim={v.phase === 'claim'}>
          {#if turnDir}
            <span class="dir-pip dir-{turnDir}" aria-hidden="true"></span>
          {/if}

          <div class="compass-core">
            <div class="round-line">
              <span class="round-wind" title="{WIND_NAMES[v.roundWind]} Round">
                <b>{WIND_HANZI[v.roundWind]}</b>
                <span class="rw-text">{WIND_NAMES[v.roundWind]}</span>
              </span>
              <span class="round-hand">Hand <b>{v.handIndex + 1}/{v.totalHands}</b></span>
              {#if v.settings.minFan > 0}
                <span class="min-fan">{v.settings.minFan}+ Fan</span>
              {/if}
            </div>

            <div class="meta-line">
              <span class="wall-chip" use:spot={'wall'} title="{v.wallLeft} tiles left in the wall">
                <span class="mini-back" aria-hidden="true"></span>
                <span>Wall <b>{v.wallLeft}</b></span>
              </span>

              {#if v.phase === 'claim'}
                <span class="status-tag claim">
                  {v.pending?.robKong ? '搶槓? Kong' : 'Claim'}
                </span>
              {:else if activeSeat}
                <span class="status-tag turn">
                  {activeSeat.seat === v.mySeat ? 'Your turn' : activeSeat.name}
                </span>
              {/if}
            </div>
          </div>

          {#if v.total !== null && left !== null}
            <div class="compass-timer">
              <Timer {left} total={v.total} paused={v.paused} size={42} />
            </div>
          {/if}

          {#if v.pending?.robKong}
            <div class="rob-chip" title="Added Kong tile — can be robbed">
              <Tile tile={v.pending.tile} size="xs" pose="flat" labeled={v.settings.labels} />
            </div>
          {/if}
        </div>

        <div class="rivers" class:no-discards={!anyDiscards}>
          {@render river(topSeat, 'top')}
          {@render river(leftSeat, 'left')}
          {@render river(rightSeat, 'right')}
          {@render river(bottomSeat, 'bottom')}
          {#if !anyDiscards}
            <span class="empty-discards">Waiting for first discard…</span>
          {/if}
        </div>
      </div>

      {@render seatCard(bottomSeat, 'bottom')}
    </div>
  </Felt>
</div>

<style>
  .mj-felt {
    display: grid;
    min-width: 0;
    max-width: 100%;
  }
  .mj-felt > :global(.felt) {
    min-width: 0;
    min-height: 0;
  }

  .mj-board {
    display: grid;
    gap: var(--s-2);
    min-width: 0;
    min-height: 0;
  }

  /* ── Seat Badges ─────────────────────────────────────────────── */
  .seat {
    display: grid;
    gap: 4px;
    padding: 8px 10px;
    border-radius: var(--r-md);
    background: rgb(8 24 18 / 0.58);
    border: 1.5px solid rgb(255 255 255 / 0.12);
    min-width: 0;
    transition: border-color var(--dur-fast) ease, box-shadow var(--dur-fast) ease;
  }
  .seat.active {
    border-color: var(--felt-turn);
    box-shadow:
      0 0 0 1px color-mix(in srgb, var(--felt-turn) 55%, transparent),
      0 0 16px color-mix(in srgb, var(--felt-turn) calc(28% * var(--glow)), transparent);
  }
  .seat.me {
    background: rgb(10 34 26 / 0.72);
  }
  .seat.offline { opacity: 0.68; }

  .seat-main {
    display: grid;
    gap: 6px;
    min-width: 0;
  }
  .seat-head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .seat-id {
    flex: 1;
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .name-row {
    display: flex;
    align-items: baseline;
    gap: 5px;
    min-width: 0;
  }
  .sname {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 700;
    font-size: 0.88rem;
    color: var(--felt-text);
  }
  .you-tag {
    flex: none;
    font-style: normal;
    font-size: max(min(var(--text-floor), calc(0.74rem / var(--text-scale))), 0.74rem);
    font-weight: 800;
    color: var(--felt-turn);
  }
  .badge-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 6px;
    font-size: max(min(var(--text-floor), calc(0.78rem / var(--text-scale))), 0.78rem);
    color: var(--felt-dim);
  }

  .wind {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 1px 5px;
    border-radius: 6px;
    background: rgb(255 255 255 / 0.12);
    color: var(--felt-text);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.8rem;
    line-height: 1.25;
  }
  .wind.dealer {
    background: color-mix(in srgb, var(--c-gold) 26%, rgb(0 0 0 / 0.35));
    color: var(--felt-turn);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c-gold) 55%, transparent);
  }
  .dealer-mark {
    font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem);
    opacity: 0.92;
  }

  .sscore {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.84rem;
    color: var(--felt-turn);
    font-variant-numeric: tabular-nums;
  }

  .tile-count {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: var(--felt-dim);
  }
  .mini-back {
    width: 10px;
    height: 14px;
    border-radius: 2px;
    background: linear-gradient(160deg, var(--tile-back-hi), var(--tile-back));
    border: 1px solid rgb(255 255 255 / 0.28);
    display: inline-block;
    flex: none;
  }

  .pill {
    flex: none;
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: var(--r-pill);
    font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem);
    font-weight: 800;
    line-height: 1.25;
    white-space: nowrap;
  }
  .pill.tenpai {
    background: color-mix(in srgb, var(--c-gold) 28%, rgb(0 0 0 / 0.4));
    border: 1px solid color-mix(in srgb, var(--c-gold) 70%, transparent);
    color: var(--felt-turn);
  }
  .pill.upwind {
    background: color-mix(in srgb, var(--c-mahjong) 24%, rgb(0 0 0 / 0.36));
    border: 1px solid color-mix(in srgb, var(--c-mahjong) 60%, transparent);
    color: #c9ffe9;
  }
  .pill.subtle {
    background: rgb(255 255 255 / 0.1);
    color: var(--felt-dim);
  }
  .pill.off {
    background: color-mix(in srgb, var(--c-bad) 32%, rgb(0 0 0 / 0.4));
    color: #ffd8df;
  }

  /* ── Open Melds ──────────────────────────────────────────────── */
  .melds {
    --tile-w: 26px;
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    align-items: center;
    min-width: 0;
  }
  .meld {
    display: inline-flex;
    gap: 2px;
    padding: 2px 3px;
    border-radius: 6px;
    background: rgb(0 0 0 / 0.28);
  }
  .meld-tile {
    display: inline-flex;
    flex: none;
  }
  .self-melds-mobile {
    display: none;
  }

  /* ── Central Well & Compass ──────────────────────────────────── */
  .well {
    display: grid;
    gap: var(--s-2);
    min-width: 0;
    min-height: 0;
    align-content: center;
  }

  .compass {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--s-2);
    padding: 8px 12px;
    border-radius: var(--r-md);
    background: rgb(7 22 17 / 0.78);
    border: 2px solid color-mix(in srgb, var(--felt-rim-2) 85%, transparent);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.08), 0 4px 14px rgb(0 0 0 / 0.28);
    min-width: 0;
    transition: border-color var(--dur-fast) ease;
  }
  .compass.claim {
    border-color: color-mix(in srgb, var(--c-pass) 80%, var(--felt-rim-2));
  }
  .compass[data-turn='top'] { border-top-color: var(--felt-turn); }
  .compass[data-turn='right'] { border-right-color: var(--felt-turn); }
  .compass[data-turn='bottom'] { border-bottom-color: var(--felt-turn); }
  .compass[data-turn='left'] { border-left-color: var(--felt-turn); }

  .dir-pip {
    display: none;
    position: absolute;
    width: 0;
    height: 0;
    pointer-events: none;
  }

  .compass-core {
    display: grid;
    gap: 4px;
    min-width: 0;
    justify-items: center;
    text-align: center;
  }
  .round-line, .meta-line {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 4px 8px;
    font-size: 0.8rem;
    color: var(--felt-dim);
  }
  .round-wind b {
    font-family: var(--font-display);
    font-size: 0.96rem;
    color: var(--felt-turn);
    margin-right: 2px;
  }
  .round-hand b {
    color: var(--felt-text);
    font-family: var(--font-display);
  }
  .min-fan {
    padding: 1px 6px;
    border-radius: var(--r-pill);
    background: rgb(255 255 255 / 0.1);
    color: var(--felt-dim);
    font-weight: 700;
    font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem);
  }
  .wall-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: var(--r-pill);
    background: var(--felt-chip);
    color: var(--felt-dim);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .wall-chip b {
    color: var(--felt-text);
    font-family: var(--font-display);
  }
  .status-tag {
    padding: 2px 8px;
    border-radius: var(--r-pill);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: max(min(var(--text-floor), calc(0.76rem / var(--text-scale))), 0.76rem);
    white-space: nowrap;
    max-width: 120px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .status-tag.turn {
    background: color-mix(in srgb, var(--felt-turn) 20%, rgb(0 0 0 / 0.35));
    color: var(--felt-turn);
  }
  .status-tag.claim {
    background: color-mix(in srgb, var(--c-pass) 28%, rgb(0 0 0 / 0.35));
    color: #fff3d1;
  }
  .compass-timer {
    flex: none;
    display: grid;
    place-items: center;
  }
  .rob-chip {
    --tile-w: 24px;
    flex: none;
    display: inline-flex;
  }

  /* ── Discard Rivers ──────────────────────────────────────────── */
  .rivers {
    display: grid;
    gap: 6px;
    min-width: 0;
  }
  .river {
    display: grid;
    gap: 3px;
    min-width: 0;
  }
  .river-tag {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem);
    font-weight: 700;
    color: var(--felt-dim);
    min-width: 0;
  }
  .rt-wind {
    font-family: var(--font-display);
    font-weight: 800;
    color: var(--felt-text);
  }
  .rt-wind.dealer { color: var(--felt-turn); }
  .rt-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .river-tiles {
    --tile-w: var(--river-tw, 26px);
    display: grid;
    grid-template-columns: repeat(6, var(--river-tw, 26px));
    gap: 2px;
    align-content: start;
  }
  .discard-item {
    position: relative;
    display: inline-flex;
    border-radius: calc(var(--river-tw, 26px) * 0.16);
    flex: none;
  }
  .discard-item.latest {
    z-index: 2;
  }
  .discard-item.latest::after {
    content: '';
    position: absolute;
    inset: -3px;
    border-radius: calc(var(--river-tw, 26px) * 0.22);
    border: 2px solid var(--c-gold);
    box-shadow: 0 0 10px color-mix(in srgb, var(--c-gold) calc(65% * var(--glow)), transparent);
    pointer-events: none;
    animation: latestPulse 1.5s ease-in-out infinite;
  }
  .empty-discards {
    display: none;
    text-align: center;
    font-size: 0.84rem;
    color: var(--felt-dim);
    opacity: 0.82;
    padding: var(--s-2) 0;
  }

  @keyframes latestPulse {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.55; transform: scale(1.06); }
  }

  /* ── Desktop & Tablet: 4-Seat Compass Table (>= 760px) ───────── */
  @media (min-width: 760px) {
    .mj-felt {
      height: clamp(380px, calc(100dvh - 260px), 760px);
    }
    .mj-felt > :global(.felt) {
      height: 100%;
      align-content: stretch;
    }

    .mj-board {
      height: 100%;
      grid-template-columns: minmax(136px, 186px) minmax(0, 1fr) minmax(136px, 186px);
      grid-template-rows: auto minmax(0, 1fr) auto;
      grid-template-areas:
        'top    top    top'
        'left   well   right'
        'bottom bottom bottom';
      align-items: center;
      gap: var(--s-2);
    }

    .seat.top {
      grid-area: top;
      justify-self: center;
      width: min(100%, 620px);
    }
    .seat.bottom {
      grid-area: bottom;
      justify-self: center;
      width: min(100%, 620px);
    }
    .seat.top .seat-main,
    .seat.bottom .seat-main {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--s-3);
      flex-wrap: wrap;
    }
    .seat.top .melds,
    .seat.bottom .melds {
      justify-content: flex-end;
    }

    .seat.left {
      grid-area: left;
      align-self: center;
    }
    .seat.right {
      grid-area: right;
      align-self: center;
    }
    .seat.left .melds,
    .seat.right .melds {
      --tile-w: clamp(22px, 2.3vw, 26px);
    }

    .well {
      grid-area: well;
      --river-tw: clamp(19px, min(2.7dvh, 2.25vw), 26px);
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) auto minmax(0, 1fr);
      grid-template-areas:
        '.      r-top    .'
        'r-left compass  r-right'
        '.      r-bottom .';
      align-items: center;
      justify-items: center;
      gap: 6px 8px;
      height: 100%;
      width: 100%;
      padding: 6px;
      border-radius: var(--r-md);
      background: rgb(5 22 16 / 0.34);
      border: 1px solid rgb(255 255 255 / 0.08);
      overflow: hidden;
    }

    /* Flatten .rivers so its 4 children join the .well grid areas directly */
    .rivers {
      display: contents;
    }
    .river-tag {
      display: none;
    }
    .r-top,
    .r-bottom,
    .r-left,
    .r-right {
      min-width: 0;
      min-height: 0;
      max-height: 100%;
      max-width: 100%;
      overflow-y: auto;
      overflow-x: hidden;
      scrollbar-width: thin;
      scrollbar-color: rgb(255 255 255 / 0.25) transparent;
      padding: 3px;
    }
    .r-top {
      grid-area: r-top;
      align-self: end;
      justify-self: center;
    }
    .r-top .river-tiles {
      align-content: end;
    }
    .r-bottom {
      grid-area: r-bottom;
      align-self: start;
      justify-self: center;
    }
    .r-left {
      grid-area: r-left;
      justify-self: end;
      align-self: center;
    }
    .r-right {
      grid-area: r-right;
      justify-self: start;
      align-self: center;
    }

    .compass {
      grid-area: compass;
      flex-direction: column;
      gap: 6px;
      padding: 10px 12px;
      min-width: clamp(114px, 14vw, 152px);
      max-width: 170px;
    }
    .rw-text { display: none; }
    .dir-pip { display: block; }
    .dir-top {
      top: -8px; left: 50%; transform: translateX(-50%);
      border-left: 6px solid transparent; border-right: 6px solid transparent;
      border-bottom: 6px solid var(--felt-turn);
    }
    .dir-bottom {
      bottom: -8px; left: 50%; transform: translateX(-50%);
      border-left: 6px solid transparent; border-right: 6px solid transparent;
      border-top: 6px solid var(--felt-turn);
    }
    .dir-left {
      left: -8px; top: 50%; transform: translateY(-50%);
      border-top: 6px solid transparent; border-bottom: 6px solid transparent;
      border-right: 6px solid var(--felt-turn);
    }
    .dir-right {
      right: -8px; top: 50%; transform: translateY(-50%);
      border-top: 6px solid transparent; border-bottom: 6px solid transparent;
      border-left: 6px solid var(--felt-turn);
    }
    .empty-discards { display: none; }
  }

  /* ── Mobile Portrait (< 760px) ───────────────────────────────── */
  @media (max-width: 759px) {
    .mj-felt > :global(.felt) {
      padding: var(--s-2);
      gap: 6px;
      border-radius: 20px;
      border-width: 4px;
    }
    .mj-board {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      grid-template-areas:
        'left   top    right'
        'well   well   well'
        'bottom bottom bottom';
      gap: 6px;
    }

    .seat.left { grid-area: left; }
    .seat.top { grid-area: top; }
    .seat.right { grid-area: right; }
    .seat.bottom { grid-area: bottom; }

    /* Compact 3-column opponent strip */
    .seat.left,
    .seat.top,
    .seat.right {
      padding: 6px;
    }
    .seat.left .seat-head,
    .seat.top .seat-head,
    .seat.right .seat-head {
      gap: 5px;
      align-items: flex-start;
    }
    .seat.left :global(.avatar),
    .seat.top :global(.avatar),
    .seat.right :global(.avatar) {
      --size: 26px !important;
    }
    .seat.left .sname,
    .seat.top .sname,
    .seat.right .sname {
      font-size: 0.8rem;
    }
    .seat.left .badge-row,
    .seat.top .badge-row,
    .seat.right .badge-row {
      gap: 2px 4px;
      font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem);
    }
    .seat.left .pill.subtle,
    .seat.top .pill.subtle,
    .seat.right .pill.subtle,
    .seat.left .pill.upwind {
      display: none;
    }
    .seat.left .melds,
    .seat.top .melds,
    .seat.right .melds {
      --tile-w: 22px;
      gap: 3px;
    }
    .seat.left .meld,
    .seat.top .meld,
    .seat.right .meld {
      gap: 1px;
      padding: 2px;
    }

    /* Hide duplicate bottom seat card for seated players on mobile;
       show only a slim "Your melds" row if they have exposed melds. */
    .seat.seated-bottom .seat-main {
      display: none;
    }
    .seat.seated-bottom.no-melds {
      display: none;
    }
    .seat.seated-bottom {
      padding: 5px 8px;
      background: rgb(6 22 16 / 0.52);
    }
    .self-melds-mobile {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .sm-label {
      font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem);
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--felt-dim);
      white-space: nowrap;
    }
    .self-melds-mobile .melds.compact {
      --tile-w: 24px;
    }

    /* Compact central strip + clean open discard zone */
    .well {
      grid-area: well;
      gap: 6px;
    }
    .compass {
      justify-content: space-between;
      padding: 6px 10px;
    }
    .compass-core {
      justify-items: start;
      text-align: left;
      gap: 2px;
    }
    .round-line,
    .meta-line {
      justify-content: flex-start;
      gap: 4px 7px;
      font-size: max(min(var(--text-floor), calc(0.76rem / var(--text-scale))), 0.76rem);
    }
    .compass-timer :global(.timer) {
      --size: 38px !important;
    }

    .rivers {
      --river-tw: 22px;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
      padding: 6px 8px;
      border-radius: var(--r-md);
      background: rgb(5 22 16 / 0.36);
      border: 1px solid rgb(255 255 255 / 0.08);
    }
    .river-tiles {
      grid-template-columns: repeat(auto-fill, var(--river-tw, 22px));
    }
    .river.empty {
      display: none;
    }
    .rivers.no-discards .empty-discards {
      display: block;
      grid-column: 1 / -1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .discard-item.latest::after {
      animation: none;
    }
  }
</style>
