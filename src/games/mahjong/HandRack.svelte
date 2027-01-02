<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { spot } from '../../lib/cards/fly';
  import { haptic } from '../../lib/haptics';
  import { unlockAudio } from '../../lib/sound';
  import type { MahjongAdvice } from './advisor';
  import { visibleTileCounts } from './bot';
  import { createHandOrder } from './handOrder.svelte';
  import Tile from './Tile.svelte';
  import {
    WIND_HANZI,
    WIND_NAMES,
    kindOf,
    tileHanzi,
    tileName,
    type TileId,
    type TileKind,
  } from './tiles';
  import type { View } from './view';
  import { unlockMahjongSpeech } from './voice';

  let {
    v,
    disabled = false,
    highlightKinds = [],
    advice = null,
    ondiscard,
    onselfwin,
    onselfkong,
    onselectkind,
  }: {
    v: View;
    disabled?: boolean;
    highlightKinds?: readonly number[];
    advice?: MahjongAdvice | null;
    ondiscard: (tile: TileId) => void;
    onselfwin: () => void;
    onselfkong: (kind: TileKind) => void;
    onselectkind?: (kind: TileKind | null) => void;
  } = $props();

  const handOrder = createHandOrder();

  let selected = $state<TileId | null>(null);
  let sentAt = $state<number | null>(null);
  let stripWidth = $state(0);
  let vh = $state(0);
  let stripEl: HTMLDivElement | undefined = $state();

  const selectedKind = $derived(selected !== null ? kindOf(selected) : null);

  $effect(() => {
    onselectkind?.(selectedKind);
  });

  onDestroy(() => {
    onselectkind?.(null);
  });

  const seenOnTable = $derived.by(() => {
    if (selectedKind === null) return 0;
    const total = visibleTileCounts(v)[selectedKind] ?? 0;
    let inHand = 0;
    for (const t of v.myHand) {
      if (kindOf(t) === selectedKind) inHand++;
    }
    return Math.max(0, total - inHand);
  });

  interface DragState {
    tile: TileId;
    isDrawn: boolean;
    fromIndex: number;
    pointerId: number;
    startX: number;
    startY: number;
    dx: number;
    dy: number;
    moved: boolean;
    active: boolean;
    dropIndex: number; // -1 when dragging drawn tile and staying on drawn slot
    dropBarX: number | null;
    slotCenters: number[];
    slotLefts: number[];
    slotRights: number[];
    slotStep: number;
    drawnCenter: number | null;
    gameId: string;
    handIndex: number;
    stripWidth: number;
    mainLen: number;
    drawnId: TileId | null;
  }

  let drag = $state<DragState | null>(null);
  let dragEl: HTMLElement | null = null;
  let suppressClickUntil = 0;

  // Sync hand order before DOM paint so tiles never flash in an unsorted order.
  $effect.pre(() => {
    const id = v.id;
    const handIndex = v.handIndex;
    const hand = v.myHand;
    const drawn = v.myDrawn;
    untrack(() => {
      handOrder.sync(id, handIndex, hand, drawn);
    });
  });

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

  // Cancel any in-flight drag if the hand/turn/layout changes, auto-sort turns on, or game pauses so slot geometry is never stale.
  $effect(() => {
    const d = drag;
    if (!d) return;
    if (
      handOrder.autoSort ||
      v.paused ||
      v.id !== d.gameId ||
      v.handIndex !== d.handIndex ||
      stripWidth !== d.stripWidth ||
      handOrder.mainIds.length !== d.mainLen ||
      handOrder.drawnId !== d.drawnId ||
      (!handOrder.mainIds.includes(d.tile) && handOrder.drawnId !== d.tile)
    ) {
      cancelDrag();
    }
  });

  // Cancel drag if window loses focus or tab becomes hidden while dragging; clean up on end or destroy.
  $effect(() => {
    if (!drag) return;
    const onBlur = () => cancelDrag();
    const onVisibility = () => {
      if (document.hidden) cancelDrag();
    };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  });

  const sending = $derived(sentAt === v.at);
  const canAct = $derived(v.myTurn && !v.paused && !disabled && !sending);
  const mySeatObj = $derived(v.mySeat !== null ? (v.seats[v.mySeat] ?? null) : null);
  const isReady = $derived(Boolean(mySeatObj?.tenpai || v.waiting.length > 0));

  const slotCount = $derived(handOrder.mainIds.length + (handOrder.drawnId !== null ? 1 : 0));
  const tileGap = $derived(
    slotCount >= 13 && stripWidth > 0 && stripWidth < 380
      ? 1
      : slotCount >= 13 && stripWidth > 0 && stripWidth < 460
        ? 2
        : 4,
  );
  const drawnGap = $derived(
    handOrder.drawnId !== null
      ? stripWidth > 0 && stripWidth < 380
        ? 5
        : stripWidth > 0 && stripWidth < 460
          ? 7
          : 12
      : 0,
  );
  const maxTileW = $derived(vh > 0 && vh <= 560 ? 38 : 50);
  const tileW = $derived(
    stripWidth > 0
      ? Math.max(
          20,
          Math.min(
            maxTileW,
            Math.floor(
              (stripWidth - drawnGap - Math.max(0, slotCount - 1) * tileGap - 8) /
                Math.max(1, slotCount),
            ),
          ),
        )
      : 44,
  );
  const hideTileBadge = $derived(tileW < 28);
  const contentW = $derived(
    slotCount * tileW + Math.max(0, slotCount - 1) * tileGap + drawnGap + 8,
  );
  const stripOverflowing = $derived(stripWidth > 0 && contentW > stripWidth);

  const selectedWaits = $derived.by(() => {
    if (!v.settings.hints || !canAct || selected === null || !v.tenpaiMap) return null;
    return v.tenpaiMap[kindOf(selected)] ?? null;
  });

  const showAdvice = $derived(v.myTurn && v.phase === 'discard' && !v.paused && !disabled && !sending && Boolean(advice));
  const bestDiscard = $derived(showAdvice ? (advice?.recommendedDiscard ?? null) : null);
  const bestDiscardTile = $derived(bestDiscard?.tile ?? null);
  const bestSelf = $derived(showAdvice ? (advice?.selfAction ?? null) : null);
  const isBestZimo = $derived(bestSelf?.kind === 'zimo');
  const bestKongKind = $derived(
    bestSelf && (bestSelf.kind === 'ankong' || bestSelf.kind === 'addkong')
      ? (bestSelf.tileKind ?? null)
      : null,
  );
  const adviceCaption = $derived.by(() => {
    if (!showAdvice) return null;
    if (bestSelf?.kind === 'zimo') {
      return `Best play: Self-Draw Mahjong — ${bestSelf.reason}`;
    }
    if (bestSelf && bestSelf.tileKind !== undefined) {
      const label = bestSelf.kind === 'ankong' ? 'Concealed Kong' : 'Kong';
      return `Best play: ${label} (${tileName(bestSelf.tileKind)}) — ${bestSelf.reason}`;
    }
    if (bestDiscard) {
      return `Best play: ${tileName(bestDiscard.kind)} — ${bestDiscard.reason}`;
    }
    return null;
  });

  function isTenpaiTile(tile: TileId): boolean {
    if (!v.settings.hints || !canAct || !v.tenpaiMap) return false;
    return Object.prototype.hasOwnProperty.call(v.tenpaiMap, kindOf(tile));
  }

  function isHighlighted(tile: TileId): boolean {
    return highlightKinds.length > 0 && highlightKinds.includes(kindOf(tile));
  }

  function unlockMedia() {
    unlockAudio();
    unlockMahjongSpeech();
  }

  function tapTile(tile: TileId) {
    if (!canAct) return;
    unlockMedia();
    if (selected === tile) {
      selected = null;
      sentAt = v.at;
      haptic.light();
      ondiscard(tile);
    } else {
      selected = tile;
      haptic.light();
    }
  }

  function confirmDiscard() {
    if (!canAct || selected === null) return;
    const tile = selected;
    selected = null;
    sentAt = v.at;
    unlockMedia();
    haptic.light();
    ondiscard(tile);
  }

  function doSelfWin() {
    if (!canAct || !v.canSelfWin) return;
    sentAt = v.at;
    unlockMedia();
    haptic.light();
    onselfwin();
  }

  function doSelfKong(kind: TileKind) {
    if (!canAct) return;
    sentAt = v.at;
    unlockMedia();
    haptic.light();
    onselfkong(kind);
  }

  function toggleAutoSort() {
    unlockMedia();
    cancelDrag();
    handOrder.toggleAutoSort();
    haptic.light();
  }

  function onTilePointerDown(e: PointerEvent, tile: TileId, isDrawn: boolean, fromIndex: number) {
    // Auto-sort is a strict toggle: never start a drag when auto-sort is enabled.
    if (handOrder.autoSort) return;
    if (drag || v.paused) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!stripEl) return;

    const stripRect = stripEl.getBoundingClientRect();
    const els = [...stripEl.querySelectorAll<HTMLElement>('[data-slot-index]')].sort(
      (a, b) => Number(a.dataset.slotIndex) - Number(b.dataset.slotIndex),
    );
    const mainLen = handOrder.mainIds.length;
    const slotCenters: number[] = [];
    const slotLefts: number[] = [];
    const slotRights: number[] = [];
    let drawnCenter: number | null = null;

    for (const el of els) {
      const rect = el.getBoundingClientRect();
      const idx = Number(el.dataset.slotIndex);
      if (idx < mainLen) {
        slotCenters.push(rect.left + rect.width / 2);
        slotLefts.push(rect.left - stripRect.left);
        slotRights.push(rect.right - stripRect.left);
      } else {
        drawnCenter = rect.left + rect.width / 2;
      }
    }

    const slotStep = tileW + tileGap;
    const target = e.currentTarget as HTMLElement;
    dragEl = target;

    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      /* ignore capture errors on synthetic pointers */
    }

    drag = {
      tile,
      isDrawn,
      fromIndex,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      dx: 0,
      dy: 0,
      moved: false,
      active: false,
      dropIndex: isDrawn ? -1 : fromIndex,
      dropBarX: null,
      slotCenters,
      slotLefts,
      slotRights,
      slotStep,
      drawnCenter,
      gameId: v.id,
      handIndex: v.handIndex,
      stripWidth,
      mainLen,
      drawnId: handOrder.drawnId,
    };
  }

  function cancelDrag(e?: Event) {
    const d = drag;
    if (!d) return;
    if (e && 'pointerId' in e && (e as PointerEvent).pointerId !== d.pointerId) return;
    drag = null;
    const el = dragEl;
    dragEl = null;
    if (el) {
      try {
        el.releasePointerCapture(d.pointerId);
      } catch {
        /* ignore */
      }
    }
  }

  function onTilePointerMove(e: PointerEvent) {
    const d = drag;
    if (!d || e.pointerId !== d.pointerId) return;

    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.hypot(dx, dy) >= 12) d.moved = true;
    if (!d.active) {
      if (Math.hypot(dx, dy) < 14 || Math.abs(dx) <= Math.abs(dy) * 1.2) return;
      d.active = true;
      selected = null;
    }

    d.dx = dx;
    d.dy = dy;

    const mainLen = d.slotCenters.length;
    const halfGap = tileGap / 2;

    if (d.isDrawn) {
      if (mainLen === 0) {
        d.dropIndex = 0;
        d.dropBarX = null;
        return;
      }
      if (d.drawnCenter !== null && e.clientX >= d.drawnCenter - tileW * 0.3) {
        d.dropIndex = -1;
        d.dropBarX = null;
        return;
      }
      let idx = 0;
      for (let i = 0; i < mainLen; i++) {
        if (e.clientX > d.slotCenters[i]) idx++;
      }
      d.dropIndex = idx;
      d.dropBarX =
        idx < mainLen
          ? (d.slotLefts[idx] ?? 0) - halfGap
          : (d.slotRights[mainLen - 1] ?? 0) + halfGap;
      return;
    }

    let idx = 0;
    for (let i = 0; i < mainLen; i++) {
      if (i === d.fromIndex) continue;
      if (e.clientX > d.slotCenters[i]) idx++;
    }
    d.dropIndex = idx;
    if (idx === d.fromIndex) {
      d.dropBarX = null;
    } else if (idx < d.fromIndex) {
      d.dropBarX = (d.slotLefts[idx] ?? 0) - halfGap;
    } else {
      d.dropBarX = (d.slotRights[idx] ?? 0) + halfGap;
    }
  }

  function finishDrag(e: PointerEvent, cancelled: boolean) {
    const d = drag;
    if (!d || e.pointerId !== d.pointerId) return;
    drag = null;
    dragEl = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }

    if (cancelled) return;
    suppressClickUntil = performance.now() + 350;

    if (d.active) {
      if (d.isDrawn) {
        if (d.dropIndex >= 0) {
          unlockMedia();
          handOrder.reorder(d.tile, d.dropIndex);
          haptic.light();
        }
      } else if (d.dropIndex !== d.fromIndex) {
        unlockMedia();
        handOrder.reorder(d.tile, d.dropIndex);
        haptic.light();
      }
    } else if (!d.moved && canAct) {
      tapTile(d.tile);
    }
  }

  function onTileClick(tile: TileId) {
    // Pointer interactions already handled tap/drag on pointerup; allow keyboard Enter/Space here.
    if (performance.now() < suppressClickUntil) return;
    if (!canAct) return;
    tapTile(tile);
  }

  function onTileKeyDown(e: KeyboardEvent, tile: TileId) {
    if (handOrder.autoSort) return;
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      e.stopPropagation();
      unlockMedia();
      handOrder.nudge(tile, e.key === 'ArrowLeft' ? -1 : 1);
      haptic.light();
    }
  }

  function slotShiftX(index: number, isDrawn: boolean): number {
    const d = drag;
    if (!d || !d.active || isDrawn) return 0;

    if (d.isDrawn) {
      if (d.dropIndex >= 0 && index >= d.dropIndex) {
        return Math.round(tileW * 0.28);
      }
      return 0;
    }

    if (index === d.fromIndex) return 0;
    if (d.fromIndex < d.dropIndex && index > d.fromIndex && index <= d.dropIndex) {
      return -d.slotStep;
    }
    if (d.fromIndex > d.dropIndex && index >= d.dropIndex && index < d.fromIndex) {
      return d.slotStep;
    }
    return 0;
  }

  function tileTip(tile: TileId, isDrawn: boolean): string {
    const name = tileName(kindOf(tile));
    const prefix = isDrawn ? `Just drawn: ${name}` : name;
    if (canAct) {
      return handOrder.autoSort
        ? `${prefix} — tap to select, tap again to discard`
        : `${prefix} — tap to select, tap again to discard, drag or Alt+Arrows to reorder`;
    }
    return handOrder.autoSort ? prefix : `${prefix} — drag or Alt+Arrows to reorder`;
  }
</script>

<svelte:window bind:innerHeight={vh} />

<section class="rack" class:my-turn={canAct} aria-label="Your concealed tiles">
  {#if canAct && (v.canSelfWin || v.selfKongKinds.length > 0)}
    <div class="special-acts">
      {#if v.canSelfWin}
        <button
          type="button"
          class="sact win"
          class:recommended={isBestZimo}
          data-no-hold=""
          data-tip="Declare Self-Draw Mahjong (自摸) and win this hand now"
          onclick={doSelfWin}
        >
          <span>自摸 Self-Draw Mahjong!</span>
          {#if v.selfWinFan !== null}<span>+{v.selfWinFan}F</span>{/if}
          {#if isBestZimo}<em class="best-tag">★ BEST</em>{/if}
        </button>
      {/if}
      {#each v.selfKongKinds as kind (kind)}
        {@const isBestKong = bestKongKind === kind}
        <button
          type="button"
          class="sact kong"
          class:recommended={isBestKong}
          data-no-hold=""
          data-tip="Declare Kong on {tileName(kind)} and draw a replacement tile"
          onclick={() => doSelfKong(kind)}
        >
          <span>槓 Kong ({tileName(kind)})</span>
          {#if isBestKong}<em class="best-tag">★ BEST</em>{/if}
        </button>
      {/each}
    </div>
  {/if}

  {#if adviceCaption}
    <div class="advice-tip" role="note">
      <span aria-hidden="true">💡</span>
      <span class="advice-txt">{adviceCaption}</span>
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
    <div class="head-left" class:has-discard={canAct && selected !== null}>
      {#if mySeatObj}
        <span
          class="self-chip"
          class:dealer={mySeatObj.isDealer}
          aria-label="{WIND_NAMES[mySeatObj.seatWind]} Wind{mySeatObj.isDealer ? ' Dealer' : ''}, {mySeatObj.score} points{isReady ? ', ready to win' : ''}"
        >
          <span class="sc-wind">{WIND_HANZI[mySeatObj.seatWind]}{#if mySeatObj.isDealer}<span class="sc-dealer" aria-hidden="true">莊</span>{/if}</span>
          <span class="sc-score">{mySeatObj.score}</span>
          {#if isReady}
            <span class="sc-ready">叫糊</span>
          {/if}
        </span>
      {/if}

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
        <span
          class="seen-pill"
          class:hot={seenOnTable > 0}
          aria-label="{seenOnTable} matching {seenOnTable === 1 ? 'copy' : 'copies'} visible on table"
        >
          {seenOnTable} on table
        </span>
      {:else}
        <span class="turn-hint">
          {#if sending}
            Sent…
          {:else if canAct}
            Your turn
          {:else if v.phase === 'claim'}
            Claim window
          {:else}
            {v.myHand.length} tiles
          {/if}
        </span>
      {/if}
    </div>

    <div class="sort-controls">
      <button
        type="button"
        class="pill-btn sort-toggle"
        class:on={handOrder.autoSort}
        aria-pressed={handOrder.autoSort}
        data-no-hold=""
        data-tip={handOrder.autoSort
          ? 'Auto-sort is on — your hand stays sorted after every play. Tap for manual order.'
          : 'Manual order — drag tiles to arrange. Tap to turn auto-sort back on.'}
        onclick={toggleAutoSort}
      >
        <span>{handOrder.autoSort ? '⇅ Sorted' : '✋ Manual'}</span>
      </button>
    </div>
  </div>

  <div class="tiles-scroll" bind:clientWidth={stripWidth}>
    <div
      class="tiles"
      class:manual={!handOrder.autoSort}
      class:overflowing={stripOverflowing}
      bind:this={stripEl}
      style:--tile-w="{tileW}px"
      style:--tile-gap="{tileGap}px"
      style:--drawn-gap="{drawnGap}px"
      role="group"
      aria-label={handOrder.autoSort
        ? 'Concealed hand'
        : 'Concealed hand (drag or press Alt with Arrow keys to reorder)'}
    >
      {#if drag?.active && drag.dropBarX !== null}
        <span class="drop-bar" style:left="{drag.dropBarX}px" aria-hidden="true"></span>
      {/if}

      {#each handOrder.mainIds as tile, i (tile)}
        {@const tenpai = isTenpaiTile(tile)}
        {@const isBestPick = bestDiscardTile === tile}
        {@const isDraggingThis = Boolean(drag?.active && drag.tile === tile)}
        {@const shiftX = slotShiftX(i, false)}
        <span
          class="slot"
          class:tenpai
          class:best-pick={isBestPick}
          class:dragging={isDraggingThis}
          data-slot-index={i}
          data-hand-tile={tile}
          style:transform={isDraggingThis
            ? `translate3d(${drag?.dx ?? 0}px, -10px, 0) scale(1.06)`
            : shiftX !== 0
              ? `translate3d(${shiftX}px, 0, 0)`
              : undefined}
          use:spot={`tile:${tile}`}
        >
          {#if isBestPick || tenpai}
            <span class="slot-pips" aria-hidden="true">
              {#if tenpai}
                <span
                  class="tenpai-dot inline"
                  title="Discarding this leaves you 1 tile from Mahjong"
                ></span>
              {/if}
              {#if isBestPick}
                <span class="best-pip">BEST</span>
              {/if}
            </span>
          {/if}
          <button
            type="button"
            class="tile-btn"
            class:selected={selected === tile}
            class:inactive={!canAct}
            data-no-hold=""
            data-tip={tileTip(tile, false)}
            aria-label={tileTip(tile, false)}
            aria-pressed={selected === tile}
            onpointerdown={(e) => onTilePointerDown(e, tile, false, i)}
            onpointermove={onTilePointerMove}
            onpointerup={(e) => finishDrag(e, false)}
            onpointercancel={(e) => finishDrag(e, true)}
            onlostpointercapture={cancelDrag}
            onclick={() => onTileClick(tile)}
            onkeydown={(e) => onTileKeyDown(e, tile)}
          >
            <Tile
              {tile}
              size="md"
              labeled={v.settings.labels}
              hideBadge={hideTileBadge}
              selected={selected === tile}
              highlighted={isHighlighted(tile)}
              disabled={false}
            />
          </button>
        </span>
      {/each}

      {#if handOrder.drawnId !== null}
        {@const drawn = handOrder.drawnId}
        {@const tenpai = isTenpaiTile(drawn)}
        {@const isBestPick = bestDiscardTile === drawn}
        {@const drawnIdx = handOrder.mainIds.length}
        {@const isDraggingThis = Boolean(drag?.active && drag.tile === drawn)}
        {#key drawn}
          <span
            class="slot drawn-slot"
            class:tenpai
            class:best-pick={isBestPick}
            class:dragging={isDraggingThis}
            data-slot-index={drawnIdx}
            data-hand-tile={drawn}
            data-drawn-tile=""
            style:transform={isDraggingThis
              ? `translate3d(${drag?.dx ?? 0}px, -10px, 0) scale(1.06)`
              : undefined}
            use:spot={`tile:${drawn}`}
          >
            <span class="drawn-pips" aria-hidden="true">
              {#if tenpai}
                <span class="tenpai-dot inline"></span>
              {/if}
              {#if isBestPick}
                <span class="best-pip">BEST</span>
              {:else}
                <span class="new-pip">NEW</span>
              {/if}
            </span>
            <button
              type="button"
              class="tile-btn"
              class:selected={selected === drawn}
              class:inactive={!canAct}
              data-no-hold=""
              data-tip={tileTip(drawn, true)}
              aria-label={tileTip(drawn, true)}
              aria-pressed={selected === drawn}
              onpointerdown={(e) => onTilePointerDown(e, drawn, true, drawnIdx)}
              onpointermove={onTilePointerMove}
              onpointerup={(e) => finishDrag(e, false)}
              onpointercancel={(e) => finishDrag(e, true)}
              onlostpointercapture={cancelDrag}
              onclick={() => onTileClick(drawn)}
              onkeydown={(e) => onTileKeyDown(e, drawn)}
            >
              <Tile
                tile={drawn}
                size="md"
                labeled={v.settings.labels}
                hideBadge={hideTileBadge}
                fresh={true}
                selected={selected === drawn}
                highlighted={isHighlighted(drawn)}
                disabled={false}
              />
            </button>
          </span>
        {/key}
      {/if}
    </div>
  </div>
</section>

<style>
  .rack {
    display: grid;
    gap: var(--s-2);
    padding: var(--s-2) var(--s-3) var(--s-3);
    border-radius: var(--r-lg);
    background: var(--surface);
    border: 2px solid var(--line);
    min-width: 0;
    max-width: 100%;
  }
  .rack.my-turn {
    border-color: var(--accent);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 36%, transparent);
  }

  .special-acts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s-2);
  }
  .sact {
    --face: var(--c-mahjong);
    --edge: color-mix(in srgb, var(--c-mahjong) 52%, black);
    --ink: var(--on-accent);
    flex: 1 1 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--s-2);
    min-height: var(--tap-sm);
    padding: 4px var(--s-4) 7px;
    border: 1.5px solid color-mix(in srgb, var(--face) 78%, white);
    border-radius: var(--r-md);
    background: linear-gradient(180deg, color-mix(in srgb, var(--face) 86%, white), var(--face) 48%);
    color: var(--ink);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.98rem;
    cursor: pointer;
    touch-action: manipulation;
    box-shadow:
      inset 0 1.5px 0 rgb(255 255 255 / 0.28),
      0 3px 0 var(--edge),
      0 6px 14px rgb(0 0 0 / 0.24);
    margin-bottom: 3px;
    transition: transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
  }
  .sact:active {
    transform: translateY(2px);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.2),
      0 1px 0 var(--edge);
  }
  .sact.win {
    --face: var(--tile-red);
    --edge: color-mix(in srgb, var(--tile-red) 52%, black);
    --ink: #fffaf0;
    border-color: color-mix(in srgb, #ffd166 78%, var(--tile-red));
    box-shadow:
      inset 0 1.5px 0 rgb(255 250 230 / 0.34),
      0 3px 0 var(--edge),
      0 0 14px color-mix(in srgb, #ffd166 calc(34% * var(--glow)), transparent);
    animation: winPulse 1.5s ease-in-out infinite;
  }
  .sact.win span {
    padding: 1px 7px;
    border-radius: var(--r-pill);
    background: rgb(0 0 0 / 0.24);
    color: #ffe8a3;
    font-size: 0.84rem;
  }
  .sact.recommended {
    border: 2px solid var(--c-gold);
    box-shadow:
      inset 0 1.5px 0 rgb(255 250 230 / 0.4),
      0 3px 0 var(--edge),
      0 0 0 2px color-mix(in srgb, var(--c-gold) 48%, transparent),
      0 0 16px color-mix(in srgb, var(--c-gold) calc(52% * var(--glow)), transparent);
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

  .advice-tip {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px var(--s-3);
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--c-gold) 12%, var(--bg-sunk));
    border: 1px solid color-mix(in srgb, var(--c-gold) 42%, transparent);
    color: var(--text);
    font-size: 0.82rem;
    font-weight: 600;
    line-height: 1.25;
    min-width: 0;
  }
  .advice-txt {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .waits {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--s-2);
    padding: var(--s-1) var(--s-3);
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--c-gold) 12%, var(--bg-sunk));
    border: 1px solid color-mix(in srgb, var(--c-gold) 42%, transparent);
  }
  .waits.ready {
    background: color-mix(in srgb, var(--c-mahjong) 12%, var(--bg-sunk));
    border-color: color-mix(in srgb, var(--c-mahjong) 42%, transparent);
  }
  .w-lbl {
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--text);
  }
  .w-tiles {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    align-items: center;
  }
  .w-item {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  .w-fan {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.8rem;
    color: var(--c-gold);
  }

  .rack-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    row-gap: 6px;
    min-height: 36px;
    min-width: 0;
  }
  .head-left {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s-2);
    row-gap: 6px;
    min-width: 0;
    flex: 1 1 auto;
  }
  .head-left.has-discard {
    min-width: auto;
  }

  /* Compact inline self chip shown on mobile (<760px) to avoid a duplicate player bar. */
  .self-chip {
    display: none;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1px solid var(--line-strong);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.82rem;
    color: var(--text);
    white-space: nowrap;
    flex: none;
  }
  .self-chip.dealer {
    border-color: color-mix(in srgb, var(--c-gold) 65%, var(--line));
  }
  .sc-wind {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    color: var(--accent);
  }
  .sc-dealer {
    padding: 0 3px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--c-gold) 24%, transparent);
    color: var(--c-gold);
    font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem);
    line-height: 1.25;
  }
  .sc-score {
    color: var(--c-gold);
    font-variant-numeric: tabular-nums;
  }
  .sc-ready {
    padding: 0 5px;
    border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-mahjong) 24%, transparent);
    color: var(--c-mahjong);
    font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem);
  }

  .turn-hint {
    font-size: 0.84rem;
    font-weight: 600;
    color: var(--text-dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .discard-btn {
    --face: var(--accent);
    --edge: color-mix(in srgb, var(--accent) 52%, black);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    max-width: 100%;
    min-height: 36px;
    padding: 4px var(--s-3) 5px;
    border: 0;
    border-radius: var(--r-pill);
    background: linear-gradient(180deg, color-mix(in srgb, var(--face) 84%, white), var(--face) 50%);
    color: var(--on-accent);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.84rem;
    line-height: 1.2;
    text-align: center;
    white-space: normal;
    cursor: pointer;
    touch-action: manipulation;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.28),
      0 3px 0 var(--edge);
    margin-bottom: 2px;
    transition: transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
  }
  .discard-btn:active {
    transform: translateY(2px);
    box-shadow: 0 1px 0 var(--edge);
  }

  .seen-pill {
    display: inline-flex;
    align-items: center;
    padding: 3px 9px;
    border-radius: var(--r-pill);
    border: 1.5px solid var(--line-strong);
    background: var(--bg-sunk);
    color: var(--text-dim);
    font-family: var(--font-display);
    font-size: 0.8rem;
    font-weight: 800;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    flex: none;
  }
  .seen-pill.hot {
    border-color: rgb(56 189 248 / 0.7);
    background: rgb(56 189 248 / 0.16);
    color: #38bdf8;
  }

  .sort-controls {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex: none;
    margin-left: auto;
  }
  .pill-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 32px;
    padding: 0 12px;
    border-radius: var(--r-pill);
    border: 1.5px solid var(--line-strong);
    background: transparent;
    color: var(--text-dim);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 0.8rem;
    cursor: pointer;
    touch-action: manipulation;
    white-space: nowrap;
    transition:
      background var(--dur-fast) ease,
      border-color var(--dur-fast) ease,
      color var(--dur-fast) ease,
      box-shadow var(--dur-fast) ease,
      transform var(--dur-fast) var(--ease-out);
  }
  .pill-btn:active {
    transform: scale(0.95);
  }
  .sort-toggle.on {
    background: var(--c-mahjong);
    border-color: color-mix(in srgb, var(--c-mahjong) 72%, white);
    color: var(--on-accent);
    font-weight: 800;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.26),
      0 0 10px color-mix(in srgb, var(--c-mahjong) calc(36% * var(--glow)), transparent);
  }

  .tiles-scroll {
    width: 100%;
    max-width: 100%;
    min-width: 0;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    touch-action: pan-x;
  }

  .tiles {
    position: relative;
    display: flex;
    flex-wrap: nowrap;
    justify-content: safe center;
    align-items: flex-end;
    gap: var(--tile-gap, 4px);
    width: max-content;
    min-width: 100%;
    box-sizing: border-box;
    padding: 22px 4px 10px;
    user-select: none;
    -webkit-user-select: none;
  }
  .tiles.overflowing {
    justify-content: flex-start;
  }

  .drop-bar {
    position: absolute;
    top: 18px;
    bottom: 8px;
    width: 3px;
    margin-left: -1.5px;
    border-radius: var(--r-pill);
    background: var(--c-gold);
    box-shadow: 0 0 8px color-mix(in srgb, var(--c-gold) 80%, transparent);
    pointer-events: none;
    z-index: 6;
  }

  .slot {
    position: relative;
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    flex: none;
    transition: transform var(--dur-fast) var(--ease-out);
  }
  .slot.dragging {
    z-index: 25;
    transition: none;
    filter: drop-shadow(0 12px 16px rgb(0 0 0 / 0.42));
  }
  .drawn-slot {
    margin-left: var(--drawn-gap, 12px);
  }

  .tile-btn {
    display: inline-flex;
    padding: 0;
    margin: 0;
    border: 0;
    border-radius: calc(var(--tile-w, 44px) * 0.14);
    background: transparent;
    cursor: pointer;
    touch-action: pan-x;
    -webkit-tap-highlight-color: transparent;
    user-select: none;
    -webkit-user-select: none;
  }
  .tiles.manual .tile-btn {
    cursor: grab;
    touch-action: none;
  }
  .tiles.manual .slot.dragging .tile-btn {
    cursor: grabbing;
  }
  .tile-btn.inactive {
    cursor: default;
  }
  .tiles.manual .tile-btn.inactive {
    cursor: grab;
  }
  .tile-btn:focus-visible {
    outline: 2.5px solid var(--c-mahjong);
    outline-offset: 2px;
  }

  .slot.best-pick .tile-btn {
    box-shadow:
      0 0 0 2px var(--c-gold),
      0 0 12px color-mix(in srgb, var(--c-gold) calc(62% * var(--glow)), transparent);
  }

  .slot-pips,
  .drawn-pips {
    position: absolute;
    top: -15px;
    left: 50%;
    transform: translateX(-50%);
    display: inline-flex;
    align-items: center;
    gap: 3px;
    pointer-events: none;
    white-space: nowrap;
  }
  .tenpai-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--c-gold);
    box-shadow: 0 0 6px var(--c-gold);
    pointer-events: none;
  }
  .tenpai-dot.inline {
    position: static;
    flex: none;
  }
  .best-pip {
    padding: 1px 4px;
    border-radius: 4px;
    background: linear-gradient(135deg, var(--c-gold), var(--c-mahjong));
    color: #17141f;
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 900;
    line-height: 1.1;
    letter-spacing: 0.04em;
    box-shadow: 0 0 8px color-mix(in srgb, var(--c-gold) 60%, transparent);
  }
  .new-pip {
    padding: 1px 4px;
    border-radius: 4px;
    background: var(--felt-turn);
    color: #17141f;
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 900;
    line-height: 1.1;
    letter-spacing: 0.04em;
  }

  @keyframes winPulse {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(1.018); }
  }

  @media (max-width: 759px), (orientation: landscape) and (max-height: 580px) {
    .self-chip {
      display: inline-flex;
    }
  }

  @media (orientation: landscape) and (max-height: 560px) {
    .rack {
      padding: 4px 8px 5px;
      gap: 3px;
      border-radius: var(--r-md);
    }
    .rack-head {
      min-height: 28px;
      gap: 6px;
      row-gap: 3px;
    }
    .discard-btn {
      min-height: 30px;
      padding: 2px 10px 3px;
      font-size: 0.8rem;
    }
    .pill-btn {
      min-height: 28px;
      padding: 0 9px;
      font-size: 0.8rem;
    }
    .seen-pill {
      padding: 2px 7px;
      font-size: 0.8rem;
    }
    .tiles {
      padding: 15px 4px 4px;
    }
    .drop-bar {
      top: 12px;
      bottom: 2px;
    }
    .slot-pips,
    .drawn-pips {
      top: -13px;
    }
    .advice-tip,
    .waits {
      padding: 2px 8px;
    }
  }

  @media (max-width: 460px) {
    .rack {
      padding: var(--s-2) 6px var(--s-2);
      gap: 6px;
    }
    .rack-head {
      gap: 6px;
    }
    .discard-btn {
      font-size: 0.8rem;
      padding: 4px 10px 5px;
    }
    .pill-btn {
      padding: 0 8px;
      font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .sact.win {
      animation: none;
    }
    .slot,
    .sact,
    .discard-btn,
    .pill-btn {
      transition: none;
    }
  }
</style>
