<script lang="ts">
  import { haptic } from '../../lib/haptics';
  import { sfx, unlockAudio } from '../../lib/sound';
  import Tile from './Tile.svelte';
  import { kindOf, tileHanzi, tileName, type TileId, type TileKind } from './tiles';
  import type { View } from './view';

  let {
    v,
    disabled = false,
    ondiscard,
    onselfwin,
    onselfkong,
  }: {
    v: View;
    disabled?: boolean;
    ondiscard: (tile: TileId) => void;
    onselfwin: () => void;
    onselfkong: (kind: TileKind) => void;
  } = $props();

  let selected = $state<TileId | null>(null);
  let sentAt = $state<number | null>(null);

  // Clear selection and pending send lock whenever hand or turn advances.
  $effect(() => {
    void v.at;
    sentAt = null;
    if (selected !== null && (!v.myHand.includes(selected) || !v.myTurn)) {
      selected = null;
    }
  });

  // Safety fallback if a move was refused without advancing v.at so controls never get stuck.
  $effect(() => {
    if (sentAt === null) return;
    const t = setTimeout(() => {
      sentAt = null;
    }, 1500);
    return () => clearTimeout(t);
  });

  const sending = $derived(sentAt === v.at);
  const canAct = $derived(v.myTurn && !v.paused && !disabled && !sending);

  const splitHand = $derived.by(() => {
    const drawn = v.myDrawn;
    if (drawn !== null && v.myHand.includes(drawn)) {
      const rest = v.myHand.filter((t) => t !== drawn);
      return { main: rest, drawn };
    }
    return { main: v.myHand, drawn: null as TileId | null };
  });

  const selectedWaits = $derived.by(() => {
    if (!v.settings.hints || !canAct || selected === null || !v.tenpaiMap) return null;
    return v.tenpaiMap[kindOf(selected)] ?? null;
  });

  function isTenpaiTile(tile: TileId): boolean {
    if (!v.settings.hints || !canAct || !v.tenpaiMap) return false;
    return Object.prototype.hasOwnProperty.call(v.tenpaiMap, kindOf(tile));
  }

  function tapTile(tile: TileId) {
    if (!canAct) return;
    unlockAudio();
    if (selected === tile) {
      selected = null;
      sentAt = v.at;
      sfx.tap();
      haptic.light();
      ondiscard(tile);
    } else {
      selected = tile;
      sfx.tick();
      haptic.light();
    }
  }

  function confirmDiscard() {
    if (!canAct || selected === null) return;
    const tile = selected;
    selected = null;
    sentAt = v.at;
    unlockAudio();
    sfx.tap();
    haptic.light();
    ondiscard(tile);
  }

  function doSelfWin() {
    if (!canAct || !v.canSelfWin) return;
    sentAt = v.at;
    unlockAudio();
    haptic.light();
    onselfwin();
  }

  function doSelfKong(kind: TileKind) {
    if (!canAct) return;
    sentAt = v.at;
    unlockAudio();
    haptic.light();
    onselfkong(kind);
  }
</script>

<section class="rack" class:my-turn={canAct} aria-label="Your concealed tiles">
  {#if canAct && (v.canSelfWin || v.selfKongKinds.length > 0)}
    <div class="special-acts">
      {#if v.canSelfWin}
        <button
          type="button"
          class="sact win"
          data-no-hold=""
          data-tip="Declare Self-Draw Mahjong (自摸) and win this hand now"
          onclick={doSelfWin}
        >
          🀄 Self-Draw Mahjong! {#if v.selfWinFan !== null}<span>+{v.selfWinFan} Fan</span>{/if}
        </button>
      {/if}
      {#each v.selfKongKinds as kind (kind)}
        <button
          type="button"
          class="sact kong"
          data-no-hold=""
          data-tip="Declare Kong on {tileName(kind)} and draw a replacement tile"
          onclick={() => doSelfKong(kind)}
        >
          槓 Kong ({tileName(kind)})
        </button>
      {/each}
    </div>
  {/if}

  {#if selectedWaits && selectedWaits.length > 0}
    <div class="waits" role="status">
      <span class="w-lbl">Discarding {selected !== null ? tileName(kindOf(selected)) : ''} waits on:</span>
      <div class="w-tiles">
        {#each selectedWaits as wk (wk)}
          <Tile tile={wk} byKind={true} size="xs" labeled={v.settings.labels} />
        {/each}
      </div>
    </div>
  {:else if !v.myTurn && v.settings.hints && v.waiting.length > 0}
    <div class="waits ready" role="status">
      <span class="w-lbl">叫糊 Waiting on:</span>
      <div class="w-tiles">
        {#each v.waiting as w (w.kind)}
          <span class="w-item">
            <Tile tile={w.kind} byKind={true} size="xs" labeled={v.settings.labels} />
            <span class="w-fan">{w.fan}F</span>
          </span>
        {/each}
      </div>
    </div>
  {/if}

  <div class="rack-head">
    <span class="turn-hint">
      {#if sending}
        Sent…
      {:else if canAct}
        {#if selected !== null}
          Tap <b>{tileName(kindOf(selected))}</b> again to discard
        {:else}
          Your turn — tap a tile to select, tap again to discard
        {/if}
      {:else if v.phase === 'claim'}
        Claim window in progress
      {:else}
        Your hand ({v.myHand.length} tiles)
      {/if}
    </span>

    {#if canAct && selected !== null}
      <button
        type="button"
        class="discard-btn"
        data-no-hold=""
        data-tip="Discard {tileName(kindOf(selected))} now"
        onclick={confirmDiscard}
      >
        Discard {tileName(kindOf(selected))} ({tileHanzi(kindOf(selected))})
      </button>
    {/if}
  </div>

  <div class="tiles" role="group" aria-label="Concealed hand">
    {#each splitHand.main as tile (tile)}
      {@const tenpai = isTenpaiTile(tile)}
      <span class="slot" class:tenpai>
        {#if tenpai}
          <span class="tenpai-dot" title="Discarding this leaves you 1 tile from Mahjong" aria-hidden="true"></span>
        {/if}
        <Tile
          {tile}
          size="md"
          labeled={v.settings.labels}
          selected={selected === tile}
          disabled={!canAct}
          tip={canAct ? `${tileName(kindOf(tile))} — tap to select, tap again to discard` : tileName(kindOf(tile))}
          onclick={canAct ? () => tapTile(tile) : undefined}
        />
      </span>
    {/each}

    {#if splitHand.drawn !== null}
      {@const drawn = splitHand.drawn}
      {@const tenpai = isTenpaiTile(drawn)}
      <span class="slot drawn-slot" class:tenpai>
        {#if tenpai}
          <span class="tenpai-dot" title="Discarding this leaves you 1 tile from Mahjong" aria-hidden="true"></span>
        {/if}
        <Tile
          tile={drawn}
          size="md"
          labeled={v.settings.labels}
          fresh={true}
          selected={selected === drawn}
          disabled={!canAct}
          tip={canAct ? `Just drawn: ${tileName(kindOf(drawn))} — tap to select, tap again to discard` : tileName(kindOf(drawn))}
          onclick={canAct ? () => tapTile(drawn) : undefined}
        />
      </span>
    {/if}
  </div>
</section>

<style>
  .rack {
    display: grid;
    gap: var(--s-2);
    padding: var(--s-3);
    border-radius: var(--r-lg);
    background: var(--surface);
    border: 2px solid var(--line);
    min-width: 0;
    max-width: 100%;
  }
  .rack.my-turn {
    border-color: var(--accent);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 40%, transparent);
  }

  .special-acts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s-2);
  }
  .sact {
    flex: 1 1 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--s-2);
    min-height: var(--tap);
    padding: 0 var(--s-4);
    border: 2px solid transparent;
    border-radius: var(--r-pill);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 1.05rem;
    cursor: pointer;
    touch-action: manipulation;
  }
  .sact:active { transform: scale(0.96); }
  .sact.win {
    background: linear-gradient(135deg, var(--c-gold), var(--c-mahjong));
    color: #120d24;
    border-color: var(--c-gold);
    box-shadow: 0 0 20px color-mix(in srgb, var(--c-gold) calc(55% * var(--glow)), transparent);
    animation: winPulse 1.4s ease-in-out infinite;
  }
  .sact.win span {
    padding: 2px 8px;
    border-radius: var(--r-pill);
    background: rgb(18 13 36 / 0.22);
    font-size: 0.88rem;
  }
  .sact.kong {
    background: color-mix(in srgb, var(--accent) 22%, var(--surface-hi));
    border-color: var(--accent);
    color: var(--text);
  }

  .waits {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--s-2);
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--c-gold) 14%, var(--bg-sunk));
    border: 1px solid color-mix(in srgb, var(--c-gold) 45%, transparent);
  }
  .waits.ready {
    background: color-mix(in srgb, var(--c-mahjong) 14%, var(--bg-sunk));
    border-color: color-mix(in srgb, var(--c-mahjong) 45%, transparent);
  }
  .w-lbl {
    font-size: 0.86rem;
    font-weight: 700;
    color: var(--text);
  }
  .w-tiles {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .w-item {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }
  .w-fan {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.8rem;
    color: var(--c-gold);
  }

  .rack-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    flex-wrap: wrap;
  }
  .turn-hint {
    font-size: 0.88rem;
    color: var(--text-dim);
  }
  .turn-hint b { color: var(--text); }

  .discard-btn {
    min-height: var(--tap-min);
    padding: 0 var(--s-4);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--accent);
    color: var(--on-accent);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.94rem;
    cursor: pointer;
    touch-action: manipulation;
  }
  .discard-btn:active { transform: scale(0.96); }

  .tiles {
    --tile-w: clamp(40px, 11.4vw, 50px);
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: flex-end;
    gap: 8px 4px;
    padding-top: 10px;
  }

  .slot {
    position: relative;
    display: inline-flex;
    flex-direction: column;
    align-items: center;
  }
  .drawn-slot {
    margin-left: 8px;
  }
  .tenpai-dot {
    position: absolute;
    top: -8px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--c-gold);
    box-shadow: 0 0 6px var(--c-gold);
    pointer-events: none;
  }

  @keyframes winPulse {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(1.02); }
  }

  @media (min-width: 740px) {
    .tiles {
      --tile-w: 46px;
      flex-wrap: nowrap;
      gap: 4px;
    }
    .drawn-slot { margin-left: 12px; }
  }

  @media (max-width: 440px) {
    .rack { padding: var(--s-2); }
    .tiles {
      --tile-w: clamp(38px, 11.5vw, 45px);
      gap: 8px 3px;
    }
    .drawn-slot { margin-left: 5px; }
  }

  @media (prefers-reduced-motion: reduce) {
    .sact.win { animation: none; }
  }
</style>
