<script module lang="ts">
  const NO_HOLD = '[data-no-hold]:not([data-no-hold="false"]), [data-live]:not([data-live="false"])';

  /** Whether touch-hold tooltip interception is opted out on this element or an ancestor (e.g. live gameplay controls). */
  export function isHoldBlocked(el: Element | null | undefined): boolean {
    return !!el?.closest(NO_HOLD);
  }
</script>

<script lang="ts">
  import { tick } from 'svelte';
  import { haptic } from '../lib/haptics';
  import { placeTip, tipText } from '../lib/tooltip';

  // One tooltip for the whole app (App.svelte): hovering a button with a mouse or pen, or reaching
  // it with the keyboard, shows what it does (`data-tip`; a picture-only button shows its spoken
  // name). By touch a tap acts at once, and holding a button that has a `data-tip` shows it: that
  // press then does nothing else, and the tip stays a moment after the finger lifts. A
  // `data-tip-tap` button only explains itself: a tap shows its tip. The tip never takes taps, and
  // goes on any press, Escape, scroll or when its button goes.
  const WAIT_MS = 450;
  const HOLD_MS = 500;
  const LINGER_MS = 1800;
  /** A finger moving further than this is scrolling or dragging, not holding. */
  const SLOP_PX = 10;
  let text = $state('');
  let at = $state<{ left: number; top: number } | null>(null);
  let el: HTMLDivElement | undefined = $state();
  let target: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Where the finger went down on a button with a tip; null when none is down there. */
  let press: { x: number; y: number } | null = null;
  /** The press on screen showed its tip, so the click it ends with is not a tap. */
  let held = false;

  const buttonOf = (e: Event): HTMLElement | null =>
    e.target instanceof Element ? e.target.closest<HTMLElement>('[data-tip], button, a[aria-label], [role="button"]') : null;

  function hide() {
    clearTimeout(timer);
    press = null;
    held = false;
    if (target?.getAttribute('aria-describedby') === 'tooltip') target.removeAttribute('aria-describedby');
    target = null;
    text = '';
    at = null;
  }

  async function show(b: HTMLElement) {
    const say = tipText({ tip: b.dataset.tip, label: b.getAttribute('aria-label'), shown: b.textContent ?? '' });
    if (!say || !b.isConnected) return;
    text = say;
    await tick();
    if (!el || target !== b) return;
    at = placeTip(b.getBoundingClientRect(), { width: el.offsetWidth, height: el.offsetHeight }, { width: innerWidth, height: innerHeight });
    if (b.dataset.tip && !b.hasAttribute('aria-describedby')) b.setAttribute('aria-describedby', 'tooltip');
  }

  function aim(b: HTMLElement | null, wait: number, shown?: () => void) {
    if (b === target) return;
    hide();
    if (!b) return;
    target = b;
    timer = setTimeout(() => { shown?.(); void show(b); }, wait);
  }

  /** The button a finger may hold for its tip: fields keep their own long press (select, paste),
   *  and live/opted-out controls (`data-no-hold` or `data-live`) never intercept touch holds. */
  const holdable = (e: Event): HTMLElement | null => {
    if (e.target instanceof Element && isHoldBlocked(e.target)) return null;
    const b = buttonOf(e);
    return b?.dataset.tip && !b.matches('input, textarea, select') && !isHoldBlocked(b) ? b : null;
  };

  function down(e: PointerEvent) {
    hide();
    held = false;
    const b = e.pointerType === 'touch' && e.isPrimary ? holdable(e) : null;
    if (!b) return;
    aim(b, HOLD_MS, () => { held = true; haptic.light(); });
    press = { x: e.clientX, y: e.clientY };
  }

  function linger(ms: number) {
    clearTimeout(timer);
    timer = setTimeout(hide, ms);
  }

  /** The finger lifted: a tip it showed stays to be read, one still waiting never shows. */
  function up(e: PointerEvent) {
    if (e.pointerType !== 'touch') return;
    press = null;
    if (held) linger(LINGER_MS);
    else hide();
  }

  function click(e: MouseEvent) {
    // Clicks made by code are not the finger's: on an iPhone `haptic` clicks a hidden switch.
    if (held && e.isTrusted) {
      held = false;
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    const b = buttonOf(e);
    if (!b || b.dataset.tipTap === undefined) return;
    hide();
    target = b;
    void show(b);
    linger(2 * LINGER_MS);
  }

  // A button that goes away (a page or popup closing) takes its tip along.
  $effect(() => {
    if (!text) return;
    const seen = new MutationObserver(() => { if (target && !target.isConnected) hide(); });
    seen.observe(document.body, { childList: true, subtree: true });
    return () => seen.disconnect();
  });
</script>

<svelte:window
  onpointerover={(e) => { if (e.pointerType !== 'touch') aim(buttonOf(e), WAIT_MS); }}
  onpointerdowncapture={down}
  onpointermove={(e) => { if (press && !held && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP_PX) hide(); }}
  onpointerup={up}
  onpointercancel={hide}
  oncontextmenu={(e) => { if (press && holdable(e)) e.preventDefault(); }}
  onclickcapture={click}
  onpointerout={(e) => { if (e.pointerType !== 'touch' && !e.relatedTarget) hide(); }}
  onfocusin={(e) => { const b = buttonOf(e); if (b?.matches(':focus-visible')) aim(b, WAIT_MS); }}
  onfocusout={() => { if (!held && !press) hide(); }}
  onkeydown={(e) => { if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') hide(); }}
  onscrollcapture={hide}
  onblur={hide}
/>

{#if text}
  <div id="tooltip" role="tooltip" bind:this={el} style:left="{at?.left ?? 0}px" style:top="{at?.top ?? 0}px" class:on={at}>{text}</div>
{/if}

<style>
  div {
    position: fixed; z-index: var(--z-toast); pointer-events: none; visibility: hidden;
    max-width: min(280px, calc(100vw - 16px)); width: max-content; padding: var(--s-2) var(--s-3);
    border-radius: 10px; background: var(--text); color: var(--bg); font-size: 0.9rem; line-height: 1.3; font-weight: 600;
    box-shadow: 0 6px 20px rgb(0 0 0 / 0.3);
  }
  div.on { visibility: visible; }
</style>
