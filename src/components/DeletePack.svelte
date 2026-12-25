<script lang="ts">
  import Button from './Button.svelte';
  import Popup from './Popup.svelte';
  import { haptic } from '../lib/haptics';

  // Deleting one of the player's own packs, asked the same way in every editor. It takes a hold, not
  // a tap, so nobody taps through it by habit: the button fills while it is held (a finger, the
  // mouse, or Enter or Space) and letting go early keeps the pack. A screen reader presses without
  // holding, so it is asked to press twice.
  let { name, what, shared = false, ondelete, onclose }: {
    name: string;
    /** What goes with it ("60 words"). */
    what: string;
    shared?: boolean;
    ondelete: () => void;
    onclose: () => void;
  } = $props();

  const HOLD_MS = 1500;
  let holding = $state(false);
  let early = $state(false);
  let armed = $state(false);
  /** The click coming ends a press by hand or key, which only counts when held. */
  let pressed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(timer));

  function start() {
    pressed = true;
    if (holding) return;
    holding = true;
    early = false;
    haptic.light();
    timer = setTimeout(() => { holding = false; ondelete(); }, HOLD_MS);
  }
  function stop() {
    if (!holding) return;
    clearTimeout(timer);
    holding = false;
    early = true;
  }
  const holds = (e: KeyboardEvent) => e.key === 'Enter' || e.key === ' ';
  function click() {
    if (pressed) { pressed = false; return; }
    if (armed) ondelete();
    else armed = true;
  }
</script>

<Popup title="Delete this pack?" {onclose}>
  <div class="ask">
    <p>“{name}” and its {what} will be gone from this device. This can't be undone.</p>
    {#if shared}<p>The copy in Community stays there.</p>{/if}
    <button type="button" class="hold" class:holding style:--hold="{HOLD_MS}ms"
      onpointerdown={(e) => { if (e.isPrimary && e.button === 0) start(); }} onpointerup={stop} onpointerleave={stop} onpointercancel={stop}
      onkeydown={(e) => { if (holds(e)) { e.preventDefault(); start(); } }} onkeyup={(e) => { if (holds(e)) { e.preventDefault(); stop(); pressed = false; } }}
      onblur={stop} oncontextmenu={(e) => e.preventDefault()} onclick={click}>
      <span>{armed ? 'Press again to delete' : 'Hold to delete'}</span>
    </button>
    <p class="early" role="status">{early ? 'Not deleted. Keep holding until the button fills.' : ''}</p>
    <Button variant="secondary" onclick={onclose}>Keep it</Button>
  </div>
</Popup>

<style>
  .ask { display: flex; flex-direction: column; gap: var(--s-2); }
  p { margin: 0; overflow-wrap: anywhere; }
  .hold {
    position: relative; overflow: hidden; width: 100%; min-height: var(--tap); margin-top: var(--s-2); border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-bad) 18%, var(--surface)); color: var(--on-danger); touch-action: none;
    font-family: var(--font-display); font-weight: 700; font-size: 1.1rem;
  }
  .hold span { position: relative; }
  /* The fill is the hold's own clock, so it runs with reduced motion too. */
  .hold::before {
    content: ''; position: absolute; inset: 0; background: color-mix(in srgb, var(--c-bad) 45%, transparent);
    transform: scaleX(0); transform-origin: left; transition: transform 150ms linear !important;
  }
  .hold.holding::before { transform: scaleX(1); transition: transform var(--hold) linear !important; }
  .early { min-height: 1.4em; text-align: center; color: var(--text-dim); font-size: 0.9rem; }
</style>
