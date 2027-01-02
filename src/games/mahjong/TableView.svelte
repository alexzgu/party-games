<script lang="ts">
  import { untrack } from 'svelte';
  import Felt from '../../components/cards/Felt.svelte';
  import Avatar from '../../components/room/Avatar.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import { spot } from '../../lib/cards/fly';
  import { keepPlaces } from '../../lib/cards/places.svelte';
  import Tile from './Tile.svelte';
  import { WIND_HANZI, WIND_NAMES, kindOf, tileHanzi, tileName, type TileId, type TileKind } from './tiles';
  import type { SeatView, View } from './view';
  import type { TableViewMode } from './viewPrefs';

  let {
    v,
    left,
    cutInActive = false,
    tableView = 'immersive',
    selectedKind = null,
  }: {
    v: View;
    left: number | null;
    cutInActive?: boolean;
    tableView?: TableViewMode;
    selectedKind?: TileKind | null;
  } = $props();

  const isImmersive = $derived(tableView === 'immersive');
  function isMatched(t: number): boolean {
    return selectedKind !== null && t >= 0 && kindOf(t) === selectedKind;
  }

  const START_WALL_TILES = 69; // 136 - 14 dead wall - 53 dealt
  const MAX_WALL_BRICKS = 10;
  const WALL_SIDE_ORDER: Record<'top' | 'right' | 'bottom' | 'left', number> = {
    left: 0,
    bottom: 1,
    right: 2,
    top: 3,
  };
  function wallBrickCount(side: 'top' | 'right' | 'bottom' | 'left', wallLeft: number): number {
    const clamped = Math.max(0, Math.min(START_WALL_TILES, wallLeft));
    const scaled = Math.ceil((clamped / START_WALL_TILES) * (MAX_WALL_BRICKS * 4));
    const start = WALL_SIDE_ORDER[side] * MAX_WALL_BRICKS;
    return Math.max(0, Math.min(MAX_WALL_BRICKS, scaled - start));
  }

  keepPlaces(() => v);

  const MAX_CONCURRENT_FLIGHTS = 6;

  interface Rect {
    left: number;
    top: number;
    width: number;
    height: number;
  }

  interface FlightItem {
    id: number;
    kind: 'discard' | 'meld' | 'draw';
    tile: TileId;
    back: boolean;
    left: number;
    top: number;
    width: number;
    height: number;
    keyframes: Keyframe[];
    duration: number;
    delay: number;
    easing: string;
  }

  interface FlightCtrl {
    anim: Animation | null;
    done: boolean;
    onEnd: (completed: boolean) => void;
    cancel: () => void;
  }

  interface RippleItem {
    id: number;
    x: number;
    y: number;
    w: number;
    h: number;
    tilt: number;
  }

  interface CalloutPill {
    id: number;
    hanzi: string;
    name: string;
  }

  const fast = $derived((v.settings.pace ?? 'normal') === 'fast');

  let feltWrap: HTMLDivElement | undefined = $state();
  let flights = $state<FlightItem[]>([]);
  let ripples = $state<RippleItem[]>([]);
  let inFlightDiscards = $state<ReadonlySet<number>>(new Set());
  let inFlightMelds = $state<ReadonlySet<string>>(new Set());
  let pulsingMelds = $state<ReadonlySet<string>>(new Set());
  let calloutPill = $state<CalloutPill | null>(null);

  let flightSeq = 0;
  let rippleSeq = 0;
  let pillSeq = 0;
  let seeded = false;
  let lastGameId = '';
  let lastHandIndex = -1;
  let lastDiscardSeq = 0;
  let lastWallLeft = 0;
  let lastMeldCounts: number[] = [];
  let lastMeldTileLens: number[][] = [];
  let prevRects = new Map<string, Rect>();

  const flightCtrls = new Map<number, FlightCtrl>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const rafs = new Set<number>();
  let pillHideTimer: ReturnType<typeof setTimeout> | null = null;
  let pillSafetyTimer: ReturnType<typeof setTimeout> | null = null;
  let alive = true;

  const isReducedMotion = (): boolean =>
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function boardTiltDeg(): number {
    if (!isImmersive || isReducedMotion() || typeof matchMedia === 'undefined') return 0;
    if (matchMedia('(orientation: landscape) and (min-width: 600px) and (max-height: 580px)').matches) {
      return 10;
    }
    if (matchMedia('(orientation: portrait) and (max-width: 759px), (max-width: 599px)').matches) {
      return 8;
    }
    if (matchMedia('(min-width: 760px), (orientation: landscape) and (min-width: 600px)').matches) {
      return 15;
    }
    return 8;
  }

  const rectOf = (el: Element | null): Rect | null => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0
      ? { left: r.left, top: r.top, width: r.width, height: r.height }
      : null;
  };

  function visibleEl(selector: string): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      if (rectOf(el)) return el;
    }
    return null;
  }

  function scheduleTimer(fn: () => void, ms: number): ReturnType<typeof setTimeout> {
    const id = setTimeout(() => {
      timers.delete(id);
      if (alive) fn();
    }, ms);
    timers.add(id);
    return id;
  }

  function afterPaint(fn: () => void): void {
    if (typeof requestAnimationFrame === 'function') {
      const id = requestAnimationFrame(() => {
        rafs.delete(id);
        if (alive) fn();
      });
      rafs.add(id);
    } else {
      queueMicrotask(() => {
        if (alive) fn();
      });
    }
  }

  function clearCalloutPill(): void {
    if (pillHideTimer !== null) {
      clearTimeout(pillHideTimer);
      timers.delete(pillHideTimer);
      pillHideTimer = null;
    }
    if (pillSafetyTimer !== null) {
      clearTimeout(pillSafetyTimer);
      timers.delete(pillSafetyTimer);
      pillSafetyTimer = null;
    }
    calloutPill = null;
  }

  function showCalloutPill(tile: TileId, maxMs: number): number | null {
    clearCalloutPill();
    if (cutInActive || isReducedMotion()) return null;
    const kind = kindOf(tile);
    const id = ++pillSeq;
    calloutPill = { id, hanzi: tileHanzi(kind), name: tileName(kind) };
    pillSafetyTimer = scheduleTimer(() => {
      if (calloutPill?.id === id) clearCalloutPill();
    }, maxMs);
    return id;
  }

  function scheduleHidePill(id: number | null, delayMs: number): void {
    if (id === null) return;
    if (pillHideTimer !== null) {
      clearTimeout(pillHideTimer);
      timers.delete(pillHideTimer);
    }
    pillHideTimer = scheduleTimer(() => {
      pillHideTimer = null;
      if (calloutPill?.id === id) clearCalloutPill();
    }, delayMs);
  }

  function addInFlightDiscard(tile: TileId): void {
    const next = new Set(inFlightDiscards);
    next.add(tile);
    inFlightDiscards = next;
  }

  function removeInFlightDiscard(tile: TileId): void {
    if (!inFlightDiscards.has(tile)) return;
    const next = new Set(inFlightDiscards);
    next.delete(tile);
    inFlightDiscards = next;
  }

  function addInFlightMeld(key: string): void {
    const next = new Set(inFlightMelds);
    next.add(key);
    inFlightMelds = next;
  }

  function removeInFlightMeld(key: string): void {
    if (!inFlightMelds.has(key)) return;
    const next = new Set(inFlightMelds);
    next.delete(key);
    inFlightMelds = next;
  }

  function triggerMeldPulse(meldKey: string): void {
    const next = new Set(pulsingMelds);
    next.add(meldKey);
    pulsingMelds = next;
    scheduleTimer(() => {
      if (!pulsingMelds.has(meldKey)) return;
      const cur = new Set(pulsingMelds);
      cur.delete(meldKey);
      pulsingMelds = cur;
    }, 480);
  }

  function spawnRipple(to: Rect): void {
    const id = ++rippleSeq;
    ripples = [...ripples, { id, x: to.left, y: to.top, w: to.width, h: to.height, tilt: boardTiltDeg() }];
    scheduleTimer(() => {
      ripples = ripples.filter((r) => r.id !== id);
    }, 340);
  }

  function snapshotAnchors(): Map<string, Rect> {
    const map = new Map<string, Rect>();
    if (typeof document === 'undefined') return map;

    for (const el of document.querySelectorAll('[data-hand-tile]')) {
      const k = el.getAttribute('data-hand-tile');
      const r = rectOf(el);
      if (k !== null && r) map.set(`hand:${k}`, r);
    }
    for (const el of document.querySelectorAll('[data-seat-anchor]')) {
      const k = el.getAttribute('data-seat-anchor');
      const r = rectOf(el);
      if (k !== null && r) map.set(`seat:${k}`, r);
    }
    const wallEl = visibleEl('[data-wall-anchor]');
    const wallRect = rectOf(wallEl);
    if (wallRect) map.set('wall', wallRect);

    for (const el of document.querySelectorAll('[data-discard-tile]')) {
      const k = el.getAttribute('data-discard-tile');
      const r = rectOf(el);
      if (k !== null && r) map.set(`discard:${k}`, r);
    }
    return map;
  }

  function clearAllFlights(): void {
    for (const id of rafs) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
    }
    rafs.clear();

    for (const id of timers) clearTimeout(id);
    timers.clear();
    pillHideTimer = null;
    pillSafetyTimer = null;

    const ctrls = [...flightCtrls.values()];
    flightCtrls.clear();
    flights = [];
    for (const ctrl of ctrls) {
      ctrl.done = true;
      if (ctrl.anim) {
        ctrl.anim.onfinish = null;
        ctrl.anim.oncancel = null;
        try {
          ctrl.anim.cancel();
        } catch {
          /* ignore */
        }
      }
    }

    ripples = [];
    inFlightDiscards = new Set();
    inFlightMelds = new Set();
    pulsingMelds = new Set();
    calloutPill = null;
  }

  function pushFlight(
    spec: Omit<FlightItem, 'id'>,
    onFinish: (completed: boolean) => void,
  ): void {
    while (flights.length >= MAX_CONCURRENT_FLIGHTS) {
      const oldest = flights[0];
      if (!oldest) break;
      const ctrl = flightCtrls.get(oldest.id);
      if (ctrl) ctrl.cancel();
      else flights = flights.filter((f) => f.id !== oldest.id);
    }

    const id = ++flightSeq;
    const ctrl: FlightCtrl = {
      anim: null,
      done: false,
      onEnd: (completed: boolean) => {
        if (ctrl.done) return;
        ctrl.done = true;
        flightCtrls.delete(id);
        flights = flights.filter((f) => f.id !== id);
        onFinish(completed);
      },
      cancel: () => {
        if (ctrl.done) return;
        ctrl.done = true;
        flightCtrls.delete(id);
        const a = ctrl.anim;
        ctrl.anim = null;
        if (a) {
          a.onfinish = null;
          a.oncancel = null;
          try {
            a.cancel();
          } catch {
            /* ignore */
          }
        }
        flights = flights.filter((f) => f.id !== id);
        onFinish(false);
      },
    };
    flightCtrls.set(id, ctrl);
    flights = [...flights, { ...spec, id }];
  }

  function runFlight(node: HTMLElement, f: FlightItem) {
    const ctrl = flightCtrls.get(f.id);
    if (!ctrl || typeof node.animate !== 'function') {
      ctrl?.onEnd(false);
      return {};
    }
    const anim = node.animate(f.keyframes, {
      duration: f.duration,
      delay: f.delay,
      easing: f.easing,
      fill: 'both',
    });
    ctrl.anim = anim;
    let safety: ReturnType<typeof setTimeout> | null = null;
    const clearSafety = () => {
      if (safety !== null) {
        clearTimeout(safety);
        timers.delete(safety);
        safety = null;
      }
    };
    anim.onfinish = () => {
      clearSafety();
      ctrl.onEnd(true);
    };
    anim.oncancel = () => {
      clearSafety();
      ctrl.onEnd(false);
    };
    safety = scheduleTimer(() => {
      safety = null;
      ctrl.onEnd(true);
    }, f.duration + f.delay + 180);

    return {
      destroy() {
        clearSafety();
        if (!ctrl.done) {
          ctrl.done = true;
          flightCtrls.delete(f.id);
          anim.onfinish = null;
          anim.oncancel = null;
          try {
            anim.cancel();
          } catch {
            /* ignore */
          }
        }
      },
    };
  }

  function tableCenter(): { x: number; y: number } {
    const r = rectOf(feltWrap ?? null);
    if (r) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
    return { x: vw / 2, y: vh / 2 };
  }

  function seedState(view: View): void {
    clearAllFlights();
    lastGameId = view.id;
    lastHandIndex = view.handIndex;
    lastDiscardSeq = view.lastDiscard?.seq ?? 0;
    lastWallLeft = view.wallLeft;
    lastMeldCounts = view.seats.map((s) => s.melds.length);
    lastMeldTileLens = view.seats.map((s) => s.melds.map((m) => m.tiles.length));
    seeded = true;
  }

  // Immediately hide floating tile-name pill if a Kōkasen cut-in starts.
  $effect(() => {
    if (cutInActive) clearCalloutPill();
  });

  // Unmount cleanup: cancel all WAAPI animations, rAFs, timers, and clear overlay state.
  $effect(() => {
    alive = true;
    return () => {
      alive = false;
      clearAllFlights();
    };
  });

  // Capture pre-update anchor positions BEFORE Svelte mutates the DOM.
  $effect.pre(() => {
    void v.id;
    void v.handIndex;
    void v.phase;
    void v.turn;
    void v.wallLeft;
    void v.lastDiscard?.seq;
    for (const s of v.seats) {
      void s.melds.length;
      for (const m of s.melds) void m.tiles.length;
    }
    untrack(() => {
      prevRects = snapshotAnchors();
    });
  });

  // Schedule Ghost Flight Overlay animations when game state advances.
  $effect(() => {
    const gameId = v.id;
    const handIdx = v.handIndex;
    const discard = v.lastDiscard ?? null;
    const wallLeft = v.wallLeft;
    const phase = v.phase;
    const turn = v.turn;
    const mySeat = v.mySeat;
    const isFast = fast;
    const seats = v.seats;
    const meldSig = seats.map((s) => s.melds.map((m) => m.tiles.length).join(',')).join('|');
    void meldSig;

    untrack(() => {
      if (!seeded || gameId !== lastGameId || handIdx !== lastHandIndex) {
        seedState(v);
        return;
      }

      const prev = prevRects;
      const reduced = isReducedMotion();

      // ── Flight 1: 3D Lifted Discard Flight ──────────────────────────
      if (discard && discard.seq > lastDiscardSeq) {
        lastDiscardSeq = discard.seq;
        if (!reduced) {
          const tile = discard.tile;
          const seat = discard.seat;
          const dur = isFast ? 360 : 620;
          const linger = isFast ? 60 : 180;
          const pillId = showCalloutPill(tile, dur + linger + 600);
          addInFlightDiscard(tile);

          afterPaint(() => {
            const toRect = rectOf(visibleEl(`[data-discard-tile="${tile}"]`));
            const fromRect =
              seat === mySeat
                ? (prev.get(`hand:${tile}`) ?? prev.get(`seat:${seat}`) ?? null)
                : (prev.get(`seat:${seat}`) ?? null);

            if (!toRect || !fromRect) {
              removeInFlightDiscard(tile);
              scheduleHidePill(pillId, linger);
              return;
            }

            const fromCx = fromRect.left + fromRect.width / 2;
            const fromCy = fromRect.top + fromRect.height / 2;
            const toCx = toRect.left + toRect.width / 2;
            const toCy = toRect.top + toRect.height / 2;
            const center = tableCenter();
            const midCx = center.x * 0.68 + toCx * 0.32;
            const midCy = center.y * 0.64 + toCy * 0.36;

            const dx0 = fromCx - toCx;
            const dy0 = fromCy - toCy;
            const dxMid = midCx - toCx;
            const dyMid = midCy - toCy;
            const startScale = Math.max(0.55, Math.min(1.6, fromRect.width / Math.max(toRect.width, 1)));
            const peakScale = Math.min(2.2, Math.max(1.5, 76 / Math.max(toRect.height, 1)));
            const tiltY = fromCx < midCx ? -15 : 15;
            const landTilt = boardTiltDeg();

            const discardKeyframes: Keyframe[] = [
              {
                transform: `translate3d(${dx0}px, ${dy0}px, 0) perspective(600px) rotateX(8deg) rotateY(${tiltY * 0.5}deg) scale(${startScale})`,
                filter: 'drop-shadow(0 6px 10px rgb(0 0 0 / 0.36))',
                opacity: 0.92,
                offset: 0,
              },
              {
                transform: `translate3d(${dxMid}px, ${dyMid - 18}px, 0) perspective(600px) rotateX(14deg) rotateY(${tiltY}deg) scale(${peakScale})`,
                filter: 'drop-shadow(0 22px 28px rgb(0 0 0 / 0.58))',
                opacity: 1,
                offset: 0.34,
              },
              {
                transform: `translate3d(${dxMid * 0.9}px, ${dyMid - 14}px, 0) perspective(600px) rotateX(6deg) rotateY(${tiltY * 0.25}deg) scale(${peakScale * 0.96})`,
                filter: 'drop-shadow(0 18px 24px rgb(0 0 0 / 0.52))',
                opacity: 1,
                offset: 0.58,
              },
              ...(landTilt > 0
                ? [
                    {
                      transform: `translate3d(0, -2px, 0) perspective(1150px) rotateX(${landTilt}deg) rotateY(0deg) scale(1.02)`,
                      filter: 'drop-shadow(0 4px 6px rgb(0 0 0 / 0.32))',
                      opacity: 1,
                      offset: 0.92,
                    },
                    {
                      transform: `translate3d(0, 0, 0) perspective(1150px) rotateX(${landTilt}deg) rotateY(0deg) scale(1)`,
                      filter: 'drop-shadow(0 2px 4px rgb(0 0 0 / 0.28))',
                      opacity: 1,
                      offset: 1,
                    },
                  ]
                : [
                    {
                      transform: 'translate3d(0, 0, 0) perspective(600px) rotateX(0deg) rotateY(0deg) scale(1)',
                      filter: 'drop-shadow(0 2px 4px rgb(0 0 0 / 0.28))',
                      opacity: 1,
                      offset: 1,
                    },
                  ]),
            ];

            pushFlight(
              {
                kind: 'discard',
                tile,
                back: false,
                left: toRect.left,
                top: toRect.top,
                width: toRect.width,
                height: toRect.height,
                duration: dur,
                delay: 0,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                keyframes: discardKeyframes,
              },
              (completed) => {
                removeInFlightDiscard(tile);
                if (completed) spawnRipple(toRect);
                scheduleHidePill(pillId, linger);
              },
            );
          });
        }
      }

      // ── Flight 2: Visible Meld Sweep (new melds + added kong) ───────
      interface MeldTarget {
        seat: number;
        mi: number;
        ti: number;
        tile: TileId;
        faceDown: boolean;
        fromSeat: number;
        stagger: number;
      }
      const meldTargets: MeldTarget[] = [];

      for (const s of seats) {
        const prevCount = lastMeldCounts[s.seat] ?? 0;
        const prevLens = lastMeldTileLens[s.seat] ?? [];

        for (let mi = 0; mi < s.melds.length; mi++) {
          const m = s.melds[mi];
          const isNewMeld = mi >= prevCount;
          const prevTileLen = prevLens[mi] ?? 0;
          const startTi = isNewMeld ? 0 : prevTileLen;
          if (startTi >= m.tiles.length) continue;

          for (let ti = startTi; ti < m.tiles.length; ti++) {
            const t = m.tiles[ti];
            const faceDown = t < 0 || (m.kind === 'ckong' && (ti === 0 || ti === 3));
            meldTargets.push({
              seat: s.seat,
              mi,
              ti,
              tile: faceDown ? 0 : t,
              faceDown,
              fromSeat: m.from ?? s.seat,
              stagger: ti - startTi,
            });
          }
        }
      }

      lastMeldCounts = seats.map((s) => s.melds.length);
      lastMeldTileLens = seats.map((s) => s.melds.map((m) => m.tiles.length));

      if (!reduced && meldTargets.length > 0) {
        const dur = isFast ? 340 : 560;
        const step = isFast ? 40 : 70;
        for (const mt of meldTargets) {
          addInFlightMeld(`${mt.seat}-${mt.mi}-${mt.ti}`);
        }

        afterPaint(() => {
          for (const mt of meldTargets) {
            const key = `${mt.seat}-${mt.mi}-${mt.ti}`;
            const meldKey = `${mt.seat}-${mt.mi}`;
            const toRect = rectOf(visibleEl(`[data-meld-tile="${key}"]`));
            const fromRect =
              (!mt.faceDown ? prev.get(`discard:${mt.tile}`) : undefined) ??
              (!mt.faceDown ? prev.get(`hand:${mt.tile}`) : undefined) ??
              prev.get(`seat:${mt.fromSeat}`) ??
              prev.get(`seat:${mt.seat}`) ??
              null;

            if (!toRect || !fromRect) {
              removeInFlightMeld(key);
              continue;
            }

            const dx = fromRect.left + fromRect.width / 2 - (toRect.left + toRect.width / 2);
            const dy = fromRect.top + fromRect.height / 2 - (toRect.top + toRect.height / 2);
            const startScale = Math.max(0.65, Math.min(1.5, fromRect.width / Math.max(toRect.width, 1)));
            const landTilt = boardTiltDeg();

            const meldKeyframes: Keyframe[] = [
              {
                transform: `translate3d(${dx}px, ${dy}px, 0) scale(${startScale})`,
                filter: 'drop-shadow(0 8px 14px rgb(0 0 0 / 0.4))',
                opacity: 0.9,
                offset: 0,
              },
              {
                transform: `translate3d(${dx * 0.4}px, ${dy * 0.4 - 22}px, 0) perspective(500px) rotateX(10deg) scale(1.28)`,
                filter: 'drop-shadow(0 16px 20px rgb(0 0 0 / 0.5))',
                opacity: 1,
                offset: 0.5,
              },
              ...(landTilt > 0
                ? [
                    {
                      transform: `translate3d(0, -1px, 0) perspective(1150px) rotateX(${landTilt}deg) scale(1.02)`,
                      filter: 'drop-shadow(0 4px 6px rgb(0 0 0 / 0.32))',
                      opacity: 1,
                      offset: 0.92,
                    },
                    {
                      transform: `translate3d(0, 0, 0) perspective(1150px) rotateX(${landTilt}deg) scale(1)`,
                      filter: 'drop-shadow(0 2px 4px rgb(0 0 0 / 0.28))',
                      opacity: 1,
                      offset: 1,
                    },
                  ]
                : [
                    {
                      transform: 'translate3d(0, 0, 0) scale(1)',
                      filter: 'drop-shadow(0 2px 4px rgb(0 0 0 / 0.28))',
                      opacity: 1,
                      offset: 1,
                    },
                  ]),
            ];

            pushFlight(
              {
                kind: 'meld',
                tile: mt.tile,
                back: mt.faceDown,
                left: toRect.left,
                top: toRect.top,
                width: toRect.width,
                height: toRect.height,
                duration: dur,
                delay: mt.stagger * step,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                keyframes: meldKeyframes,
              },
              (completed) => {
                removeInFlightMeld(key);
                if (completed) triggerMeldPulse(meldKey);
              },
            );
          }
        });
      }

      // ── Flight 3: Wall Draw Reveal ──────────────────────────────────
      const drewFromWall = wallLeft < lastWallLeft && phase === 'discard';
      lastWallLeft = wallLeft;

      if (drewFromWall && !reduced) {
        const dur = isFast ? 240 : 420;
        afterPaint(() => {
          const fromRect =
            prev.get('wall') ?? rectOf(visibleEl('[data-wall-anchor]'));
          const toRect =
            (turn === mySeat ? rectOf(visibleEl('[data-drawn-tile]')) : null) ??
            rectOf(visibleEl(`[data-seat-anchor="${turn}"]`));

          if (!fromRect || !toRect) return;

          const dx = fromRect.left + fromRect.width / 2 - (toRect.left + toRect.width / 2);
          const dy = fromRect.top + fromRect.height / 2 - (toRect.top + toRect.height / 2);
          const ghostW = Math.min(34, Math.max(22, fromRect.width));
          const ghostH = Math.round(ghostW * 1.38);
          const toCx = toRect.left + toRect.width / 2;
          const toCy = toRect.top + toRect.height / 2;
          const landTilt = boardTiltDeg();

          const drawKeyframes: Keyframe[] = [
            {
              transform: `translate3d(${dx}px, ${dy}px, 0) perspective(500px) rotateY(-18deg) scale(0.76)`,
              filter: 'drop-shadow(0 6px 10px rgb(0 0 0 / 0.35))',
              opacity: 0.9,
              offset: 0,
            },
            {
              transform: `translate3d(${dx * 0.45}px, ${dy * 0.45 - 16}px, 0) perspective(500px) rotateY(14deg) scale(1.12)`,
              filter: 'drop-shadow(0 14px 20px rgb(0 0 0 / 0.48))',
              opacity: 1,
              offset: 0.52,
            },
            ...(landTilt > 0
              ? [
                  {
                    transform: `translate3d(0, -1px, 0) perspective(1150px) rotateX(${landTilt}deg) rotateY(0deg) scale(0.95)`,
                    filter: 'drop-shadow(0 4px 8px rgb(0 0 0 / 0.32))',
                    opacity: 0.55,
                    offset: 0.92,
                  },
                  {
                    transform: `translate3d(0, 0, 0) perspective(1150px) rotateX(${landTilt}deg) rotateY(0deg) scale(0.9)`,
                    filter: 'drop-shadow(0 2px 6px rgb(0 0 0 / 0.3))',
                    opacity: 0.25,
                    offset: 1,
                  },
                ]
              : [
                  {
                    transform: 'translate3d(0, 0, 0) perspective(500px) rotateY(0deg) scale(0.9)',
                    filter: 'drop-shadow(0 2px 6px rgb(0 0 0 / 0.3))',
                    opacity: 0.25,
                    offset: 1,
                  },
                ]),
          ];

          pushFlight(
            {
              kind: 'draw',
              tile: 0,
              back: true,
              left: toCx - ghostW / 2,
              top: toCy - ghostH / 2,
              width: ghostW,
              height: ghostH,
              duration: dur,
              delay: 0,
              easing: 'cubic-bezier(0.28, 0.85, 0.32, 1)',
              keyframes: drawKeyframes,
            },
            () => {},
          );
        });
      }
    });
  });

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
        <div
          class="meld"
          class:ckong={m.kind === 'ckong'}
          class:meld-pulse={pulsingMelds.has(`${s.seat}-${mi}`)}
        >
          {#each m.tiles as t, ti (`${s.seat}-m${mi}-t${ti}`)}
            {@const faceDown = t < 0 || (m.kind === 'ckong' && (ti === 0 || ti === 3))}
            {@const matched = !faceDown && isMatched(t)}
            {@const meldTileKey = `${s.seat}-${mi}-${ti}`}
            <span
              class="meld-tile"
              class:same-kind={matched}
              class:in-flight={inFlightMelds.has(meldTileKey)}
              data-meld-tile={meldTileKey}
            >
              <Tile
                tile={faceDown ? 0 : t}
                size="xs"
                pose="flat"
                depth={isImmersive ? '3d' : 'flat'}
                back={faceDown}
                {matched}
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
      class:immersive-opp={isImmersive && pos !== 'bottom'}
      data-seat-anchor={s.seat}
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

      {#if isImmersive && pos !== 'bottom' && s.handCount > 0}
        <div class="opp-rack opp-rack-{pos}" aria-label="{s.handCount} concealed tiles">
          {#each { length: Math.min(13, Math.max(0, s.handCount)) } as _, ti (ti)}
            <span class="rack-tile">
              <Tile tile={0} back={true} pose="wall" size="wall" depth="3d" />
            </span>
          {/each}
        </div>
      {/if}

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
            {@const matched = isMatched(t)}
            <span
              class="discard-item"
              class:latest
              class:same-kind={matched}
              class:in-flight={inFlightDiscards.has(t)}
              data-discard-tile={t}
              use:spot={`tile:${t}`}
            >
              <Tile
                tile={t}
                size="xs"
                pose="flat"
                depth={isImmersive ? '3d' : 'flat'}
                {matched}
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

{#snippet wallRail(side: 'top' | 'right' | 'bottom' | 'left')}
  {@const count = wallBrickCount(side, v.wallLeft)}
  <div class="wall-rail w-{side}" aria-hidden="true">
    {#each { length: count } as _, bi (bi)}
      <span class="wall-brick"></span>
    {/each}
  </div>
{/snippet}

<div
  class="mj-felt mj-stage"
  class:immersive={isImmersive}
  class:compact={!isImmersive}
  class:has-self-melds={seated && (bottomSeat?.melds.length ?? 0) > 0}
  bind:this={feltWrap}
>
  <Felt game="mahjong" glow={myActiveTurn} label="Mahjong table">
    <div class="board-plane">
      {#if isImmersive}
        <span class="rail-corner rc-tl" aria-hidden="true"></span>
        <span class="rail-corner rc-tr" aria-hidden="true"></span>
        <span class="rail-corner rc-bl" aria-hidden="true"></span>
        <span class="rail-corner rc-br" aria-hidden="true"></span>
      {/if}

      <div class="mj-board">
        {@render seatCard(leftSeat, 'left')}
        {@render seatCard(topSeat, 'top')}
        {@render seatCard(rightSeat, 'right')}

        <div class="well">
          {#if isImmersive}
            {@render wallRail('top')}
            {@render wallRail('right')}
            {@render wallRail('bottom')}
            {@render wallRail('left')}
          {/if}

          <div
            class="compass"
            class:compass-3d={isImmersive}
            data-turn={turnDir ?? undefined}
            class:claim={v.phase === 'claim'}
          >
            {#if turnDir}
              <span class="dir-pip dir-{turnDir}" aria-hidden="true"></span>
            {/if}

            <div class="compass-core">
              <div class="round-line">
                <span class="round-wind" title="{WIND_NAMES[v.roundWind]} Round">
                  <b>{WIND_HANZI[v.roundWind]}</b>
                  <span class="rw-text">{WIND_NAMES[v.roundWind]}</span>
                </span>
                <span class="round-hand">Round <b>{v.handIndex + 1}/{v.totalHands}</b></span>
                {#if v.settings.minFan > 0}
                  <span class="min-fan">{v.settings.minFan}+ Fan</span>
                {/if}
              </div>

              <div class="meta-line">
                <span class="wall-chip" data-wall-anchor="" use:spot={'wall'} title="{v.wallLeft} tiles left in the wall">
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
              {@const robMatched = isMatched(v.pending.tile)}
              <div class="rob-chip" class:same-kind={robMatched} title="Added Kong tile — can be robbed">
                <Tile
                  tile={v.pending.tile}
                  size="xs"
                  pose="flat"
                  depth={isImmersive ? '3d' : 'flat'}
                  matched={robMatched}
                  labeled={v.settings.labels}
                />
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
    </div>
  </Felt>
</div>

<div class="tile-flight-layer" aria-hidden="true">
  {#each flights as f (f.id)}
    <div
      class="flight-ghost"
      style:left="{f.left}px"
      style:top="{f.top}px"
      style:--tile-w="{f.width}px"
      use:runFlight={f}
    >
      {#if f.kind === 'draw'}
        <Tile tile={0} size="sm" pose="hand" back={true} />
      {:else}
        <Tile
          tile={f.tile}
          size={f.kind === 'discard' ? 'md' : 'xs'}
          pose="hand"
          back={f.back}
          labeled={v.settings.labels}
        />
      {/if}
    </div>
  {/each}

  {#each ripples as r (r.id)}
    <div
      class="impact-ripple"
      style:left="{r.x}px"
      style:top="{r.y}px"
      style:width="{r.w}px"
      style:height="{r.h}px"
      style:--ripple-tilt="{r.tilt}deg"
    ></div>
  {/each}

  {#if calloutPill && !cutInActive}
    {#key calloutPill.id}
      <div class="discard-pill">
        <span class="dp-hanzi">{calloutPill.hanzi}</span>
        <span class="dp-sep">·</span>
        <span class="dp-name">{calloutPill.name}</span>
      </div>
    {/key}
  {/if}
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

  /* ── 2.5D Immersive Stage & Sculpted Rail ───────────────────── */
  .mj-stage.immersive > :global(.felt) {
    perspective: 1150px;
    overflow: hidden;
    border-color: #4f2a18;
    background:
      radial-gradient(ellipse 68% 58% at 50% 44%, rgb(38 148 106 / 0.32), rgb(6 32 23 / 0.42) 72%, rgb(4 18 13 / 0.68) 100%),
      repeating-linear-gradient(45deg, rgb(255 255 255 / 0.018) 0 2px, transparent 2px 4px),
      radial-gradient(ellipse at 50% 42%, color-mix(in srgb, var(--cloth) 82%, white), var(--cloth) 48%, color-mix(in srgb, var(--cloth) 52%, black));
    box-shadow:
      0 0 0 1.5px #8e6730,
      0 14px 32px rgb(0 0 0 / 0.46),
      inset 0 0 0 2px rgb(212 175 95 / 0.34),
      inset 0 1px 0 rgb(255 232 184 / 0.25),
      inset 0 12px 38px rgb(0 0 0 / 0.48),
      var(--shadow);
  }
  .mj-stage.immersive > :global(.felt.glow) {
    box-shadow:
      0 0 0 2.5px var(--felt-turn),
      0 0 28px color-mix(in srgb, var(--felt-turn) 48%, transparent),
      0 14px 32px rgb(0 0 0 / 0.48),
      inset 0 0 0 2px rgb(212 175 95 / 0.42),
      inset 0 12px 38px rgb(0 0 0 / 0.38);
  }

  .board-plane {
    position: relative;
    display: grid;
    min-width: 0;
    min-height: 0;
    width: 100%;
    height: 100%;
    transform-style: preserve-3d;
    transition: transform var(--dur-slow) var(--ease-out);
  }
  .mj-stage.immersive .board-plane {
    transform: rotateX(8deg) scale(0.97);
    transform-origin: 50% 92%;
  }

  /* Brass corner inlays framing the mahogany table plane */
  .rail-corner {
    position: absolute;
    width: 16px;
    height: 16px;
    pointer-events: none;
    z-index: 1;
    border: 0 solid color-mix(in srgb, var(--c-gold) 70%, #8f6b2f);
    opacity: 0.72;
  }
  .rc-tl { top: -4px; left: -4px; border-top-width: 2.5px; border-left-width: 2.5px; border-top-left-radius: 10px; }
  .rc-tr { top: -4px; right: -4px; border-top-width: 2.5px; border-right-width: 2.5px; border-top-right-radius: 10px; }
  .rc-bl { bottom: -4px; left: -4px; border-bottom-width: 2.5px; border-left-width: 2.5px; border-bottom-left-radius: 10px; }
  .rc-br { bottom: -4px; right: -4px; border-bottom-width: 2.5px; border-right-width: 2.5px; border-bottom-right-radius: 10px; }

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
  .mj-stage.immersive .seat {
    background: linear-gradient(180deg, rgb(10 30 22 / 0.76), rgb(6 18 14 / 0.84));
    border-color: rgb(212 175 95 / 0.24);
    box-shadow: 0 4px 12px rgb(0 0 0 / 0.28), inset 0 1px 0 rgb(255 255 255 / 0.08);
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

  /* ── Standing Concealed Opponent Racks (Immersive Mode) ──────── */
  .opp-rack {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    min-height: 0;
    filter: drop-shadow(0 3px 5px rgb(0 0 0 / 0.42));
  }
  .opp-rack-top {
    flex-direction: row;
    gap: 1px;
    --tile-w: 13px;
  }
  .opp-rack-left,
  .opp-rack-right {
    flex-direction: row;
    gap: 1px;
    --tile-w: 11px;
  }
  .rack-tile {
    display: inline-flex;
    flex: none;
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
    position: relative;
    display: inline-flex;
    flex: none;
    border-radius: 5px;
  }
  .meld-tile.same-kind {
    z-index: 2;
  }
  .self-melds-mobile {
    display: none;
  }

  /* ── Central Well, Physical Tile Walls & Compass ─────────────── */
  .well {
    position: relative;
    display: grid;
    gap: var(--s-2);
    min-width: 0;
    min-height: 0;
    align-content: center;
  }

  .wall-rail {
    position: absolute;
    display: flex;
    gap: 2px;
    pointer-events: none;
    z-index: 1;
  }
  .wall-rail.w-top {
    top: 3px;
    left: 50%;
    transform: translateX(-50%);
    flex-direction: row;
  }
  .wall-rail.w-bottom {
    bottom: 3px;
    left: 50%;
    transform: translateX(-50%);
    flex-direction: row;
  }
  .wall-rail.w-left {
    left: 3px;
    top: 50%;
    transform: translateY(-50%);
    flex-direction: column;
  }
  .wall-rail.w-right {
    right: 3px;
    top: 50%;
    transform: translateY(-50%);
    flex-direction: column;
  }
  .wall-brick {
    display: block;
    flex: none;
    border-radius: 2px;
    background: linear-gradient(180deg, #f8f3e6 0 26%, var(--tile-back-hi) 26% 58%, var(--tile-back) 58% 100%);
    border: 1px solid rgb(255 255 255 / 0.24);
    box-shadow:
      0 2px 0 #0d3d29,
      0 3px 5px rgb(0 0 0 / 0.42);
  }
  .wall-rail.w-top .wall-brick,
  .wall-rail.w-bottom .wall-brick {
    width: 11px;
    height: 7px;
  }
  .wall-rail.w-left .wall-brick,
  .wall-rail.w-right .wall-brick {
    width: 7px;
    height: 11px;
    background: linear-gradient(90deg, #f8f3e6 0 24%, var(--tile-back-hi) 24% 58%, var(--tile-back) 58% 100%);
    box-shadow:
      2px 0 0 #0d3d29,
      0 2px 4px rgb(0 0 0 / 0.42);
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
    transition: border-color var(--dur-fast) ease, box-shadow var(--dur-fast) ease;
  }
  .compass.compass-3d {
    background:
      radial-gradient(ellipse at 50% 25%, rgb(24 72 56 / 0.92), rgb(7 24 19 / 0.96) 72%),
      #0a1d17;
    border: 2px solid color-mix(in srgb, var(--c-gold) 44%, #5e3821);
    box-shadow:
      0 4px 0 #1f140d,
      0 8px 20px rgb(0 0 0 / 0.46),
      inset 0 1px 0 rgb(255 232 184 / 0.24),
      inset 0 -3px 8px rgb(0 0 0 / 0.55);
  }
  .compass.claim {
    border-color: color-mix(in srgb, var(--c-pass) 80%, var(--felt-rim-2));
  }
  .compass[data-turn='top'] { border-top-color: var(--felt-turn); }
  .compass[data-turn='right'] { border-right-color: var(--felt-turn); }
  .compass[data-turn='bottom'] { border-bottom-color: var(--felt-turn); }
  .compass[data-turn='left'] { border-left-color: var(--felt-turn); }
  .compass.compass-3d[data-turn] {
    box-shadow:
      0 4px 0 #1f140d,
      0 8px 20px rgb(0 0 0 / 0.48),
      0 0 14px color-mix(in srgb, var(--felt-turn) calc(22% * var(--glow)), transparent),
      inset 0 1px 0 rgb(255 232 184 / 0.24),
      inset 0 -3px 8px rgb(0 0 0 / 0.55);
  }

  .dir-pip {
    display: none;
    position: absolute;
    width: 0;
    height: 0;
    pointer-events: none;
    filter: drop-shadow(0 0 4px color-mix(in srgb, var(--felt-turn) 75%, transparent));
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
    position: relative;
    flex: none;
    display: inline-flex;
    border-radius: 5px;
  }
  .rob-chip.same-kind {
    z-index: 2;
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
  .discard-item.same-kind {
    z-index: 3;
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

  /* ── Landscape & Wide Desktop: Full 4-Seat Compass Table ─────── */
  @media (min-width: 760px), (orientation: landscape) and (min-width: 600px) {
    .mj-felt {
      height: clamp(380px, calc(100dvh - 260px), 760px);
    }
    .mj-felt > :global(.felt) {
      height: 100%;
      align-content: stretch;
    }
    .mj-stage.immersive .board-plane {
      transform: rotateX(15deg) scale(0.96);
      transform-origin: 50% 92%;
    }

    .mj-board {
      height: 100%;
      grid-template-columns: minmax(136px, 206px) minmax(0, 1fr) minmax(136px, 206px);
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
      width: min(100%, 640px);
    }
    .seat.bottom {
      grid-area: bottom;
      justify-self: center;
      width: min(100%, 640px);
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

    /* Immersive standing opponent tile racks facing inward */
    .seat.immersive-opp.top {
      justify-items: center;
    }
    .seat.immersive-opp.top .seat-main {
      width: 100%;
    }
    .seat.immersive-opp.left {
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: 6px;
    }
    .seat.immersive-opp.right {
      grid-template-columns: auto minmax(0, 1fr);
      align-items: center;
      gap: 6px;
    }
    .seat.immersive-opp.right .opp-rack-right {
      order: -1;
    }
    .opp-rack-top {
      --tile-w: 14px;
      gap: 2px;
      padding-top: 2px;
    }
    .opp-rack-left,
    .opp-rack-right {
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0;
      width: 18px;
      --tile-w: 12px;
    }
    .opp-rack-left .rack-tile,
    .opp-rack-right .rack-tile {
      height: 11px;
      align-items: center;
      justify-content: center;
    }
    .opp-rack-left .rack-tile {
      transform: rotate(90deg);
    }
    .opp-rack-right .rack-tile {
      transform: rotate(-90deg);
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
    .mj-stage.immersive .well {
      padding: 13px;
      background: rgb(4 19 14 / 0.44);
      border-color: rgb(212 175 95 / 0.2);
      box-shadow: inset 0 6px 18px rgb(0 0 0 / 0.42);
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

  /* ── Mobile Portrait ─────────────────────────────────────────── */
  @media (orientation: portrait) and (max-width: 759px), (max-width: 599px) {
    .mj-felt > :global(.felt) {
      padding: var(--s-2);
      gap: 6px;
      border-radius: 20px;
      border-width: 4px;
    }
    .mj-stage.immersive .board-plane {
      transform: rotateX(8deg) scale(0.97);
      transform-origin: 50% 92%;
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

    /* Compact horizontal mini standing racks in portrait immersive mode */
    .opp-rack-top,
    .opp-rack-left,
    .opp-rack-right {
      --wall-w: clamp(4px, 1.45vw, 7px);
      --tile-w: var(--wall-w);
      flex-direction: row;
      flex-wrap: nowrap;
      gap: 0;
      overflow: hidden;
      padding-top: 2px;
    }
    .opp-rack .rack-tile + .rack-tile {
      margin-left: -1px;
    }

    /* Hide duplicate bottom seat card for seated players on portrait;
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
    .mj-stage.immersive .well {
      padding: 10px 9px;
      border-radius: var(--r-md);
      background: rgb(4 19 14 / 0.34);
      border: 1px solid rgb(212 175 95 / 0.2);
    }
    .wall-rail.w-top .wall-brick,
    .wall-rail.w-bottom .wall-brick {
      width: 9px;
      height: 5px;
    }
    .wall-rail.w-left .wall-brick,
    .wall-rail.w-right .wall-brick {
      width: 5px;
      height: 9px;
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

  /* ── Short Landscape Viewports (rotated phones: 667×375, 844×390, 915×412) ── */
  @media (orientation: landscape) and (min-width: 600px) and (max-height: 580px) {
    .mj-felt {
      height: clamp(190px, calc(100dvh - 155px), 380px);
    }
    .mj-felt > :global(.felt) {
      padding: 6px;
      border-width: 4px;
      border-radius: 18px;
    }
    .mj-stage.immersive .board-plane {
      transform: rotateX(10deg) scale(0.97);
      transform-origin: 50% 92%;
    }
    .mj-board {
      grid-template-columns: minmax(108px, 148px) minmax(0, 1fr) minmax(108px, 148px);
      gap: 4px 6px;
    }
    .seat {
      padding: 4px 6px;
      gap: 2px;
    }
    .seat-main {
      gap: 3px;
    }
    .seat-head {
      gap: 5px;
    }
    .seat :global(.avatar) {
      --size: 24px !important;
    }
    .sname {
      font-size: 0.8rem;
    }
    .badge-row {
      gap: 2px 4px;
    }
    .seat.top {
      padding: 2px 8px;
      gap: 1px;
    }
    .seat.top :global(.avatar) {
      --size: 20px !important;
    }
    .seat.top .seat-id {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .seat.top .seat-main {
      flex-wrap: nowrap;
      gap: 8px;
    }
    .seat.left .melds,
    .seat.right .melds,
    .seat.top .melds {
      --tile-w: 17px;
      gap: 2px;
    }
    .meld {
      gap: 1px;
      padding: 1px 2px;
    }
    .opp-rack-top {
      --tile-w: 9px;
      gap: 1px;
      padding-top: 0;
    }
    .opp-rack-left,
    .opp-rack-right {
      width: 14px;
      --tile-w: 11px;
    }
    .opp-rack-left .rack-tile,
    .opp-rack-right .rack-tile {
      height: 8px;
    }
    .seat.seated-bottom .seat-main {
      display: none;
    }
    .seat.seated-bottom.no-melds {
      display: none;
    }
    .seat.seated-bottom {
      padding: 3px 8px;
      background: rgb(6 22 16 / 0.56);
    }
    .self-melds-mobile {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: nowrap;
      overflow-x: auto;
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
      --tile-w: 19px;
      gap: 3px;
    }

    .well {
      --river-tw: 17px;
      gap: 2px 5px;
      padding: 3px;
    }
    .mj-stage.immersive .well {
      padding: 7px;
    }
    .r-top,
    .r-bottom,
    .r-left,
    .r-right {
      padding: 2px;
    }
    .wall-rail.w-top .wall-brick,
    .wall-rail.w-bottom .wall-brick {
      width: 7px;
      height: 4px;
    }
    .wall-rail.w-left .wall-brick,
    .wall-rail.w-right .wall-brick {
      width: 4px;
      height: 7px;
    }
    .compass {
      flex-direction: row;
      padding: 3px 8px;
      gap: 5px;
      min-width: 96px;
      max-width: 158px;
    }
    .round-line,
    .meta-line {
      gap: 2px 5px;
      font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem);
    }
    .compass-timer :global(.timer) {
      --size: 26px !important;
    }
    .rail-corner {
      width: 11px;
      height: 11px;
    }
  }

  .in-flight {
    visibility: hidden;
  }

  .meld.meld-pulse {
    animation: meldGlow 480ms ease-out both;
  }

  /* ── Ghost Flight Overlay Layer (above Felt/ClaimBar z-20, below Header z-30 & CutIn z-40) ── */
  .tile-flight-layer {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 26;
    overflow: hidden;
  }

  .flight-ghost {
    position: fixed;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transform-origin: center center;
    will-change: transform, opacity, filter;
    pointer-events: none;
  }

  .impact-ripple {
    position: fixed;
    border-radius: 6px;
    border: 2.5px solid var(--c-gold);
    box-shadow: 0 0 14px color-mix(in srgb, var(--c-gold) 70%, transparent);
    pointer-events: none;
    transform-origin: center center;
    animation: impactRipple 320ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
  }

  .discard-pill {
    position: fixed;
    left: 50%;
    top: 50%;
    transform: translate(-50%, calc(-50% + 62px));
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 6px 16px;
    border-radius: var(--r-pill);
    background: rgb(6 28 21 / 0.92);
    border: 1.5px solid color-mix(in srgb, var(--c-gold) 72%, transparent);
    box-shadow: 0 10px 26px rgb(0 0 0 / 0.5), 0 0 16px color-mix(in srgb, var(--c-gold) 24%, transparent);
    color: var(--felt-text);
    white-space: nowrap;
    pointer-events: none;
    animation: pillPop 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .dp-hanzi {
    font-family: 'Noto Serif TC', 'PingFang TC', 'Hiragino Mincho ProN', var(--font-display), serif;
    font-weight: 900;
    font-size: 1.08rem;
    color: var(--felt-turn);
    line-height: 1.1;
  }

  .dp-sep {
    font-size: 0.9rem;
    color: var(--felt-dim);
    opacity: 0.7;
  }

  .dp-name {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.88rem;
    letter-spacing: 0.02em;
    color: var(--felt-text);
    line-height: 1.1;
  }

  @keyframes impactRipple {
    from {
      opacity: 0.95;
      transform: perspective(1150px) rotateX(var(--ripple-tilt, 0deg)) scale(0.95);
    }
    to {
      opacity: 0;
      transform: perspective(1150px) rotateX(var(--ripple-tilt, 0deg)) scale(1.9);
    }
  }

  @keyframes meldGlow {
    0% {
      box-shadow: 0 0 0 0 color-mix(in srgb, var(--c-gold) 85%, transparent);
      background: color-mix(in srgb, var(--c-gold) 26%, rgb(0 0 0 / 0.35));
    }
    100% {
      box-shadow: 0 0 18px 4px color-mix(in srgb, var(--c-gold) 0%, transparent);
      background: rgb(0 0 0 / 0.28);
    }
  }

  @keyframes pillPop {
    from {
      opacity: 0;
      transform: translate(-50%, calc(-50% + 70px)) scale(0.9);
    }
    to {
      opacity: 1;
      transform: translate(-50%, calc(-50% + 62px)) scale(1);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .mj-stage.immersive .board-plane {
      transform: none;
    }
    .discard-item.latest::after,
    .meld.meld-pulse {
      animation: none;
    }
  }
</style>
