<script lang="ts">
  import { tick } from 'svelte';
  import { haptic } from '../../lib/haptics';

  let {
    value = $bindable(),
    min,
    max,
    step = 1,
    pxPerStep = 18,
    snapOnScrub = false,
    zeroLabel,
    unit,
    unitPlural,
    label,
    tip,
    normalize,
    onchange,
  }: {
    value: number;
    min: number;
    max: number;
    step?: number;
    pxPerStep?: number;
    snapOnScrub?: boolean;
    zeroLabel?: string;
    unit?: string;
    unitPlural?: string;
    label: string;
    tip?: string;
    normalize?: (n: number) => number;
    onchange?: (v: number) => void;
  } = $props();

  let pillEl = $state<HTMLDivElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);
  let editing = $state(false);
  let draft = $state('');
  let scrubbing = $state(false);

  let activePointerId: number | null = null;
  let startX = 0;
  let startVal = 0;

  const DEADZONE_PX = 6;

  function formatValue(v: number): string {
    if (v === 0 && zeroLabel) return zeroLabel;
    if (unit) {
      if (unitPlural) return `${v} ${v === 1 ? unit : unitPlural}`;
      return `${v}${unit.length === 1 ? unit : ` ${unit}`}`;
    }
    return `${v}`;
  }

  const displayText = $derived(formatValue(value));

  function applyBounds(raw: number): number {
    const clamped = Math.min(max, Math.max(min, Math.round(raw)));
    if (!normalize) return clamped;
    return Math.min(max, Math.max(min, normalize(clamped)));
  }

  function stepBy(fromVal: number, deltaSteps: number): number {
    if (deltaSteps === 0) return fromVal;
    if (snapOnScrub && step > 1) {
      const base =
        deltaSteps > 0
          ? Math.floor(fromVal / step) * step
          : Math.ceil(fromVal / step) * step;
      const raw = Math.min(max, Math.max(min, base + deltaSteps * step));
      if (raw === 0 && min === 0) return 0;
      return applyBounds(raw);
    }
    return applyBounds(fromVal + deltaSteps * step);
  }

  function setNext(next: number) {
    if (next === value) return;
    value = next;
    haptic.light();
    onchange?.(next);
  }

  function commitStep(deltaSteps: number) {
    setNext(stepBy(value, deltaSteps));
  }

  function commitDirect(raw: number) {
    setNext(applyBounds(raw));
  }

  function enterEdit(initialDraft?: string) {
    if (editing) return;
    draft = initialDraft ?? String(value);
    editing = true;
    tick().then(() => {
      if (!inputEl) return;
      inputEl.focus();
      if (initialDraft === undefined) {
        inputEl.select();
      } else {
        inputEl.setSelectionRange(draft.length, draft.length);
      }
    });
  }

  function commitEdit() {
    if (!editing) return;
    editing = false;
    const trimmed = draft.trim();
    if (!trimmed) return;
    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(parsed)) return;
    setNext(applyBounds(parsed));
  }

  function cancelEdit() {
    if (!editing) return;
    editing = false;
    draft = '';
    tick().then(() => pillEl?.focus());
  }

  function handlePointerDown(e: PointerEvent & { currentTarget: HTMLDivElement }) {
    if (editing) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    activePointerId = e.pointerId;
    startX = e.clientX;
    startVal = value;
    scrubbing = false;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }

  function handlePointerMove(e: PointerEvent) {
    if (e.pointerId !== activePointerId) return;
    const dx = e.clientX - startX;
    if (!scrubbing && Math.abs(dx) >= DEADZONE_PX) {
      scrubbing = true;
    }
    if (scrubbing) {
      const deltaSteps = Math.round(dx / pxPerStep);
      const next = stepBy(startVal, deltaSteps);
      setNext(next);
    }
  }

  function handlePointerUp(e: PointerEvent & { currentTarget: HTMLDivElement }) {
    if (e.pointerId !== activePointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      /* ignore */
    }
    const wasScrubbing = scrubbing;
    activePointerId = null;
    scrubbing = false;
    if (!wasScrubbing) {
      enterEdit();
    }
  }

  function handlePointerCancel(e: PointerEvent) {
    if (e.pointerId !== activePointerId) return;
    activePointerId = null;
    scrubbing = false;
  }

  function handlePillKeydown(e: KeyboardEvent) {
    if (editing) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      commitStep(-1);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      commitStep(1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      commitDirect(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      commitDirect(max);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      enterEdit();
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[0-9]$/.test(e.key)) {
      e.preventDefault();
      enterEdit(e.key);
    }
  }

  function handleInput(e: Event & { currentTarget: HTMLInputElement }) {
    const cleaned = e.currentTarget.value.replace(/[^0-9]/g, '');
    draft = cleaned;
    if (e.currentTarget.value !== cleaned) {
      e.currentTarget.value = cleaned;
    }
  }

  function handleInputKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitEdit();
      tick().then(() => pillEl?.focus());
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      cancelEdit();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const allowed = ['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (allowed.includes(e.key)) return;
    if (e.key.length === 1 && !/^[0-9]$/.test(e.key)) {
      e.preventDefault();
    }
  }

  function handleInputBlur() {
    commitEdit();
  }
</script>

<div class="scrub-wrap">
  <div
    bind:this={pillEl}
    class="scrub-pill"
    class:scrubbing
    class:editing
    role="spinbutton"
    tabindex={editing ? -1 : 0}
    aria-label={label}
    aria-valuenow={value}
    aria-valuemin={min}
    aria-valuemax={max}
    aria-valuetext={displayText}
    data-tip={tip}
    onpointerdown={handlePointerDown}
    onpointermove={handlePointerMove}
    onpointerup={handlePointerUp}
    onpointercancel={handlePointerCancel}
    onkeydown={handlePillKeydown}
  >
    <span class="scrub-chev" class:edge={value <= min} aria-hidden="true">‹</span>
    {#if editing}
      <input
        bind:this={inputEl}
        class="scrub-input"
        type="text"
        inputmode="numeric"
        pattern="[0-9]*"
        aria-label={label}
        value={draft}
        oninput={handleInput}
        onkeydown={handleInputKeydown}
        onblur={handleInputBlur}
      />
    {:else}
      <span class="scrub-val">{displayText}</span>
    {/if}
    <span class="scrub-chev" class:edge={value >= max} aria-hidden="true">›</span>
  </div>
  <span class="scrub-hint" aria-hidden="true">
    {editing ? 'Type digits · Enter to set' : 'Slide or tap to type'}
  </span>
</div>

<style>
  .scrub-wrap {
    display: grid;
    gap: var(--s-1);
  }
  .scrub-pill {
    min-height: max(46px, var(--tap-sm));
    display: grid;
    grid-template-columns: 32px 1fr 32px;
    align-items: center;
    padding: 4px 12px;
    background: var(--bg-sunk);
    border-radius: var(--r-pill);
    border: 1.5px solid var(--line);
    touch-action: pan-y;
    user-select: none;
    cursor: ew-resize;
    transition:
      border-color var(--dur-fast) var(--ease-out),
      background var(--dur-fast) var(--ease-out),
      box-shadow var(--dur-fast) var(--ease-out);
  }
  .scrub-pill:hover {
    border-color: var(--line-strong);
  }
  .scrub-pill:focus-visible {
    outline: none;
    border-color: var(--accent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 28%, transparent);
  }
  .scrub-pill.scrubbing,
  .scrub-pill.editing {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 12%, var(--bg-sunk));
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 28%, transparent);
  }
  .scrub-pill.editing {
    cursor: text;
    user-select: text;
  }
  .scrub-chev {
    text-align: center;
    font-size: 1.25rem;
    line-height: 1;
    color: var(--text-dim);
    transition:
      color var(--dur-fast) var(--ease-out),
      opacity var(--dur-fast) var(--ease-out);
  }
  .scrub-chev.edge {
    opacity: 0.3;
  }
  .scrub-pill.scrubbing .scrub-chev:not(.edge) {
    color: var(--accent);
  }
  .scrub-val {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 1.15rem;
    line-height: 1.1;
    color: var(--text);
    font-variant-numeric: tabular-nums;
    text-align: center;
    white-space: nowrap;
  }
  .scrub-input {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 1.15rem;
    line-height: 1.1;
    color: var(--text);
    background: transparent;
    border: 0;
    outline: none;
    text-align: center;
    width: 100%;
    padding: 0;
    margin: 0;
    font-variant-numeric: tabular-nums;
  }
  .scrub-hint {
    font-size: 0.8rem;
    color: var(--text-dim);
    text-align: center;
  }
</style>
