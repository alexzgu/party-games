<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import { anchorPoint, clampInto, hasAnchor, placeIn, safeInsets, isDoubleTap, isTap, type Point, type Press } from '../lib/drag';

  // A box floating over the page that can be dragged anywhere with a finger or the mouse and is
  // kept wholly on screen (after drags, rotation and resizes). A press that barely moves is a
  // tap and reaches the buttons inside; a drag never does, and never scrolls the page.
  // `pos` is the top-left corner in px (with normalized `rx`/`ry` fractions so corners stay corners
  // across resizes and foldable small↔big screen switches), null for the default spot: with `dock`,
  // the box sits in the page's flow where the parent placed it (a place the page keeps free for it)
  // until it is first dragged, and again after a double tap on a bare spot of it (not a button, or
  // a `data-bare` one); without, it floats at the bottom right.
  let { pos = $bindable(null), dock = false, label, children }: { pos?: Point | null; dock?: boolean; label: string; children: Snippet } = $props();

  let box = $state<HTMLElement>();
  let at = $state<Point>({ x: 0, y: 0 });
  // Normalized anchor for the current `pos` (either from `pos.rx`/`ry`, or captured on first layout
  // for a legacy `{ x, y }` without fractions). Cleared whenever `pos` changes.
  let anchored: Point | null = null;
  let press: { id: number; from: Point; start: Point; moved: boolean } | null = null;
  let last: Press | null = null;
  let dragging = $state(false);
  const docked = $derived(dock && pos === null && !dragging);

  const area = () => ({ w: document.documentElement.clientWidth, h: innerHeight, insets: safeInsets() });
  const size = () => ({ w: box?.offsetWidth ?? 0, h: box?.offsetHeight ?? 0 });
  function setAt(next: Point) {
    if (next.x !== at.x || next.y !== at.y) at = next;
  }
  function fit(p: Point | null) {
    if (docked || dragging) return;
    const s = size(), a = area();
    if (!p) {
      anchored = null;
      setAt(clampInto({ x: a.w - s.w, y: a.h - s.h - 96 }, s, a));
      return;
    }
    if (hasAnchor(p)) {
      anchored = p;
      setAt(placeIn(p, s, a));
      return;
    }
    // Legacy `{ x, y }` with no saved fractions: capture its relative spot once laid out so
    // unfolding/resizing keeps it in the same corner instead of stranding it in the middle.
    if (!anchored && s.w > 0 && s.h > 0 && a.w > 0 && a.h > 0) {
      const next = anchorPoint(p, s, a);
      anchored = next;
      setAt({ x: next.x, y: next.y });
      return;
    }
    setAt(placeIn(anchored ?? p, s, a));
  }

  $effect(() => {
    if (!box) return;
    const p = pos; // placed again only when the position is set, not when a drag starts
    anchored = null;
    untrack(() => fit(p));
    let frame = 0;
    const refit = () => fit(anchored ?? p);
    const onOrient = () => {
      refit();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(refit);
    };
    addEventListener('resize', refit);
    addEventListener('orientationchange', onOrient);
    const watch = new ResizeObserver(refit); // box size ("Time!") or foldable/viewport size changes
    watch.observe(box);
    watch.observe(document.documentElement);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('resize', refit);
      removeEventListener('orientationchange', onOrient);
      watch.disconnect();
    };
  });

  function stopFollowing() {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
  }
  $effect(() => stopFollowing); // a box removed mid-drag stops listening

  function down(e: PointerEvent) {
    if (press || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const r = box!.getBoundingClientRect();
    press = { id: e.pointerId, from: { x: e.clientX, y: e.clientY }, start: docked ? { x: r.left, y: r.top } : at, moved: false };
    // The page's listeners follow a mouse that leaves the box before the drag starts.
    addEventListener('pointermove', move, { passive: false });
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }
  function move(e: PointerEvent) {
    if (!press || e.pointerId !== press.id) return;
    const to = { x: e.clientX, y: e.clientY };
    if (!press.moved && isTap(press.from, to)) return;
    if (!press.moved) {
      press.moved = true;
      dragging = true;
    }
    e.preventDefault();
    at = clampInto({ x: press.start.x + to.x - press.from.x, y: press.start.y + to.y - press.from.y }, size(), area());
  }
  function up(e: PointerEvent) {
    if (!press || e.pointerId !== press.id) return;
    const dragged = press.moved;
    press = null;
    stopFollowing();
    dragging = false;
    if (!dragged) { tapped(e); return; }
    last = null;
    const next = anchorPoint(at, size(), area());
    anchored = next;
    at = { x: next.x, y: next.y };
    pos = next;
    // The click that ends a drag must not press the button it was let go over.
    const swallow = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault(); };
    addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', swallow, { capture: true }), 50);
  }

  /** A press that stayed put: the second bare tap of a double tap docks the box again. */
  function tapped(e: PointerEvent) {
    const bareTap = e.type === 'pointerup' && e.target instanceof Element && !e.target.closest('button:not([data-bare])');
    const next: Press = { at: { x: e.clientX, y: e.clientY }, time: e.timeStamp, bareTap };
    const double = dock && isDoubleTap(last, next);
    last = double ? null : next;
    if (double) pos = null;
  }
</script>

<div class="floating" class:dragging class:docked role="group" aria-label={label} bind:this={box}
  style:left={docked ? null : `${at.x}px`} style:top={docked ? null : `${at.y}px`}
  onpointerdown={down}>
  {@render children()}
</div>

<style>
  .floating { position: fixed; z-index: var(--z-float); touch-action: none; user-select: none; -webkit-user-select: none; cursor: grab; }
  .dragging { cursor: grabbing; }
  .docked { position: relative; }
</style>
