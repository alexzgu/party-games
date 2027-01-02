<script lang="ts">
  import { haptic } from '../../lib/haptics';
  import { unlockAudio } from '../../lib/sound';
  import type { MahjongAdvice } from './advisor';
  import type { ClaimChoice } from './logic';
  import Tile from './Tile.svelte';
  import { kindOf, rankOf, tileName, type TileId } from './tiles';
  import type { View } from './view';
  import { unlockMahjongSpeech } from './voice';

  let {
    v,
    left,
    advice = null,
    onclaim,
    onhighlight,
  }: {
    v: View;
    left: number | null;
    advice?: MahjongAdvice | null;
    onclaim: (choice: ClaimChoice) => void;
    onhighlight?: (kinds: number[]) => void;
  } = $props();

  let sentAt = $state<number | null>(null);

  $effect(() => {
    void v.at;
    sentAt = null;
  });

  // Safety fallback if a claim message was dropped or refused without advancing v.at.
  $effect(() => {
    if (sentAt === null) return;
    const t = setTimeout(() => {
      sentAt = null;
    }, 1500);
    return () => clearTimeout(t);
  });

  // Clear any hand-tile highlight whenever claim phase ends or this component unmounts.
  $effect(() => {
    if (v.phase !== 'claim' || !v.claimOptions || v.myClaim !== null) {
      onhighlight?.([]);
    }
    return () => {
      onhighlight?.([]);
    };
  });

  const sent = $derived(sentAt === v.at);
  const locked = $derived(v.paused || sent);
  const pending = $derived(v.pending);
  const hasOptions = $derived(Boolean(v.claimOptions && v.myClaim === null));
  const fromName = $derived(pending ? (v.seats[pending.from]?.name ?? 'Player') : '');
  const frac = $derived(
    left !== null && v.total && v.total > 0 ? Math.max(0, Math.min(100, (left / v.total) * 100)) : 0,
  );
  const secsLeft = $derived(left !== null ? Math.max(0, Math.ceil(left / 1000)) : null);
  const recClaim = $derived(
    !v.paused && hasOptions && advice?.recommendedClaim ? advice.recommendedClaim : null,
  );

  function isRecChow(pair: [TileId, TileId]): boolean {
    if (recClaim?.kind !== 'chow' || !recClaim.chowTiles) return false;
    const [a, b] = pair;
    const [ra, rb] = recClaim.chowTiles;
    return (a === ra && b === rb) || (a === rb && b === ra);
  }

  function chowLabel(pair: [TileId, TileId], discardTile: TileId): string {
    const ranks = [
      rankOf(kindOf(pair[0])),
      rankOf(kindOf(pair[1])),
      rankOf(kindOf(discardTile)),
    ].sort((a, b) => a - b);
    return ranks.join('-');
  }

  function setHighlight(kinds: number[]) {
    onhighlight?.(kinds);
  }

  function clearHighlight() {
    onhighlight?.([]);
  }

  function pick(choice: ClaimChoice) {
    if (locked) return;
    clearHighlight();
    sentAt = v.at;
    unlockAudio();
    unlockMahjongSpeech();
    haptic.light();
    onclaim(choice);
  }
</script>

<div class="claim-anchor">
  {#if v.phase === 'claim' && pending}
    <div class="claim-dock">
      <section class="claim-bar" class:waiting={!hasOptions} aria-label="Claim options">
        {#if hasOptions && v.claimOptions}
          <div class="claim-head">
            <div class="claim-info">
              <strong>
                {sent ? 'Sent…' : pending.robKong ? 'Rob Kong' : 'Claim'}
              </strong>
              <span class="mini-tile">
                <Tile tile={pending.tile} size="xs" pose="flat" labeled={v.settings.labels} />
              </span>
              <span class="from-txt">from <b>{fromName}</b></span>
            </div>
            {#if secsLeft !== null}
              <span class="secs-pill" class:urgent={secsLeft <= 3} aria-label="{secsLeft} seconds remaining">
                {secsLeft}s
              </span>
            {/if}
          </div>

          <div class="bar-track" aria-hidden="true">
            <span class="bar-fill" style:width="{frac}%"></span>
          </div>

          <div class="claim-acts">
            {#if v.claimOptions.win}
              {@const best = recClaim?.kind === 'hu'}
              <button
                type="button"
                class="cbtn win"
                class:recommended={best}
                disabled={locked}
                data-no-hold=""
                data-tip="Call Mahjong (食糊) and win the hand with {tileName(kindOf(pending.tile))}"
                onclick={() => pick('win')}
              >
                <span>食糊 Mahjong</span>
                {#if v.claimOptions.winFan !== undefined}
                  <em class="fan-tag">+{v.claimOptions.winFan}F</em>
                {/if}
                {#if best}
                  <em class="best-tag">★ BEST</em>
                {/if}
              </button>
            {/if}

            {#if v.claimOptions.kong}
              {@const best = recClaim?.kind === 'kong'}
              <button
                type="button"
                class="cbtn kong"
                class:recommended={best}
                disabled={locked}
                data-no-hold=""
                data-tip="Call Kong (槓) to meld 4 matching {tileName(kindOf(pending.tile))} tiles and draw a bonus tile"
                onmouseenter={() => setHighlight([kindOf(pending.tile)])}
                onmouseleave={clearHighlight}
                onfocus={() => setHighlight([kindOf(pending.tile)])}
                onblur={clearHighlight}
                onclick={() => pick('kong')}
              >
                <span>槓 Kong</span>
                {#if best}
                  <em class="best-tag">★ BEST</em>
                {/if}
              </button>
            {/if}

            {#if v.claimOptions.pong}
              {@const best = recClaim?.kind === 'pong'}
              <button
                type="button"
                class="cbtn pong"
                class:recommended={best}
                disabled={locked}
                data-no-hold=""
                data-tip="Call Pong (碰) to meld 3 identical {tileName(kindOf(pending.tile))} tiles"
                onmouseenter={() => setHighlight([kindOf(pending.tile)])}
                onmouseleave={clearHighlight}
                onfocus={() => setHighlight([kindOf(pending.tile)])}
                onblur={clearHighlight}
                onclick={() => pick('pong')}
              >
                <span>碰 Pong</span>
                {#if best}
                  <em class="best-tag">★ BEST</em>
                {/if}
              </button>
            {/if}

            {#each v.claimOptions.chows as pair, i (`chow-${i}`)}
              {@const seq = chowLabel(pair, pending.tile)}
              {@const pairKinds = [kindOf(pair[0]), kindOf(pair[1])]}
              {@const best = isRecChow(pair)}
              <button
                type="button"
                class="cbtn chow"
                class:recommended={best}
                disabled={locked}
                data-no-hold=""
                data-tip="Call Chow (上) to complete the {seq} sequence"
                onmouseenter={() => setHighlight(pairKinds)}
                onmouseleave={clearHighlight}
                onfocus={() => setHighlight(pairKinds)}
                onblur={clearHighlight}
                onclick={() => pick({ t: 'chow', pair })}
              >
                <span>上 Chow {seq}</span>
                {#if best}
                  <em class="best-tag">★ BEST</em>
                {/if}
              </button>
            {/each}

            <button
              type="button"
              class="cbtn pass"
              class:recommended={recClaim?.kind === 'pass'}
              disabled={locked}
              data-no-hold=""
              data-tip="Pass on claiming {tileName(kindOf(pending.tile))}"
              onclick={() => pick('pass')}
            >
              <span>Pass</span>
              {#if recClaim?.kind === 'pass'}
                <em class="best-tag">★ BEST</em>
              {/if}
            </button>
          </div>

          {#if recClaim}
            <div class="claim-advice" role="note">
              <span aria-hidden="true">💡</span>
              <span class="adv-txt">{recClaim.reason}</span>
            </div>
          {/if}
        {:else if v.claimOptions && v.myClaim !== null}
          <div class="waiting-note" role="status" aria-label="Choice sent, waiting for other players">
            <span class="wait-inline">✓ Sent — waiting…</span>
            {#if secsLeft !== null}
              <span class="secs-pill compact">{secsLeft}s</span>
            {/if}
          </div>
        {:else}
          <div
            class="waiting-note"
            role="status"
            aria-label="Checking claims on {tileName(kindOf(pending.tile))} from {fromName}"
          >
            <span class="wait-inline">Checking claims…</span>
            {#if secsLeft !== null}
              <span class="secs-pill compact">{secsLeft}s</span>
            {/if}
          </div>
        {/if}
      </section>
    </div>
  {/if}
</div>

<style>
  /* Zero-height anchor keeps HandRack underneath completely stationary when claims appear/disappear.
     Stays at z-index 20: below HandRack's dragging tile (25), Screen's sticky header (--z-pinned: 30), and CutInBanner (--z-overlay: 40). */
  .claim-anchor {
    position: relative;
    height: 0;
    z-index: 20;
  }

  .claim-dock {
    position: absolute;
    left: var(--s-2);
    right: var(--s-2);
    bottom: var(--s-2);
    display: flex;
    justify-content: center;
    pointer-events: none;
  }

  .claim-bar {
    pointer-events: auto;
    width: min(100%, 560px);
    display: grid;
    gap: 6px;
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-lg);
    background: color-mix(in srgb, var(--surface) 94%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--c-gold) 58%, var(--line-strong));
    box-shadow:
      0 10px 28px rgb(0 0 0 / 0.36),
      0 2px 6px rgb(0 0 0 / 0.2);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    min-width: 0;
    animation: claimRise var(--dur-fast) var(--ease-out);
  }
  .claim-bar.waiting {
    width: auto;
    max-width: min(100%, 420px);
    padding: 4px 12px;
    border-radius: var(--r-pill);
    border-width: 1px;
    box-shadow: 0 4px 14px rgb(0 0 0 / 0.24);
  }

  .claim-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    min-width: 0;
  }
  .claim-info {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .claim-info strong {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.96rem;
    color: var(--text);
  }
  .mini-tile {
    display: inline-flex;
    align-items: center;
    flex: none;
    --tile-w: 22px;
  }
  .from-txt {
    min-width: 0;
    font-size: 0.84rem;
    color: var(--text-dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .from-txt b {
    color: var(--text);
  }

  .secs-pill {
    flex: none;
    min-width: 34px;
    padding: 2px 8px;
    border-radius: var(--r-pill);
    background: var(--surface);
    border: 1px solid var(--line-strong);
    color: var(--c-gold);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.8rem;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .secs-pill.compact {
    min-width: 28px;
    padding: 1px 6px;
  }
  .secs-pill.urgent {
    border-color: var(--c-bad);
    color: var(--bad-ink);
  }

  .bar-track {
    height: 4px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    overflow: hidden;
  }
  .bar-fill {
    display: block;
    height: 100%;
    background: var(--c-gold);
    transition: width 100ms linear;
  }

  .claim-acts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .cbtn {
    --face: var(--surface-hi);
    --edge: color-mix(in srgb, var(--surface-hi) 56%, black);
    --ink: var(--text);
    flex: 1 1 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-height: var(--tap-min);
    padding: 4px var(--s-3) 6px;
    border-radius: 14px;
    border: 1px solid color-mix(in srgb, var(--face) 70%, white);
    background: linear-gradient(180deg, color-mix(in srgb, var(--face) calc(100% - var(--lift, var(--key-lift))), white), var(--face) 48%);
    color: var(--ink);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.92rem;
    white-space: nowrap;
    cursor: pointer;
    touch-action: manipulation;
    margin-bottom: 3px;
    box-shadow:
      inset 0 1.5px 0 rgb(255 255 255 / 0.24),
      0 3px 0 var(--edge),
      0 5px 12px rgb(0 0 0 / 0.22);
    transition:
      transform var(--dur-fast) var(--ease-out),
      box-shadow var(--dur-fast) var(--ease-out),
      opacity var(--dur-fast) ease;
  }
  .cbtn:active:not(:disabled) {
    transform: translateY(2px);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.16),
      0 1px 0 var(--edge);
  }
  .cbtn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    transform: translateY(2px);
    box-shadow: 0 1px 0 var(--edge);
  }
  .cbtn:focus-visible {
    outline: 2.5px solid var(--c-gold);
    outline-offset: 2px;
  }

  .cbtn.win {
    --face: var(--tile-red);
    --edge: color-mix(in srgb, var(--tile-red) 52%, black);
    --ink: #fffaf0;
    --lift: 0%;
    border-color: color-mix(in srgb, #ffd166 78%, var(--tile-red));
  }
  .fan-tag {
    font-style: normal;
    padding: 1px 6px;
    border-radius: var(--r-pill);
    background: rgb(0 0 0 / 0.24);
    color: #ffe8a3;
    font-size: 0.8rem;
  }

  .cbtn.kong {
    --face: color-mix(in srgb, var(--c-gibberish) 48%, #221740);
    --edge: color-mix(in srgb, var(--face) 58%, black);
    --ink: #f7f4ff;
    --lift: 0%;
  }

  .cbtn.pong {
    --face: var(--c-mahjong);
    --edge: color-mix(in srgb, var(--c-mahjong) 52%, black);
    --ink: var(--on-accent);
  }

  .cbtn.chow {
    --face: var(--c-gold);
    --edge: color-mix(in srgb, var(--c-gold) 52%, black);
    --ink: var(--on-accent);
  }

  .cbtn.pass {
    --face: var(--bg-sunk);
    --edge: color-mix(in srgb, var(--bg-sunk) 60%, black);
    --ink: var(--text-dim);
    border-color: var(--line-strong);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.08),
      0 3px 0 var(--edge);
  }

  .cbtn.recommended {
    border: 2px solid var(--c-gold);
    box-shadow:
      inset 0 1.5px 0 rgb(255 255 255 / 0.34),
      0 3px 0 var(--edge),
      0 0 0 2px color-mix(in srgb, var(--c-gold) 45%, transparent),
      0 0 14px color-mix(in srgb, var(--c-gold) calc(48% * var(--glow)), transparent);
  }
  .cbtn.pass.recommended {
    --ink: var(--text);
  }
  .best-tag {
    font-style: normal;
    padding: 1px 6px;
    border-radius: var(--r-pill);
    background: var(--c-gold);
    color: #17141f;
    font-size: 0.8rem;
    font-weight: 900;
    letter-spacing: 0.02em;
    line-height: 1.2;
  }

  .claim-advice {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--c-gold) 12%, var(--bg-sunk));
    border: 1px solid color-mix(in srgb, var(--c-gold) 38%, transparent);
    color: var(--text);
    font-size: 0.82rem;
    font-weight: 600;
    line-height: 1.25;
    min-width: 0;
  }
  .adv-txt {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .waiting-note {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-width: 0;
    font-size: 0.82rem;
    font-weight: 600;
    line-height: 1.2;
    color: var(--text-dim);
    white-space: nowrap;
  }
  .wait-inline {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  @keyframes claimRise {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @media (orientation: landscape) and (max-height: 580px) {
    .claim-dock {
      bottom: 4px;
    }
    .claim-bar {
      gap: 4px;
      padding: 4px 10px;
    }
    .cbtn {
      min-height: 36px;
      padding: 2px 10px 4px;
      font-size: 0.86rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .claim-bar {
      animation: none;
    }
    .bar-fill,
    .cbtn {
      transition: none;
    }
  }
</style>
