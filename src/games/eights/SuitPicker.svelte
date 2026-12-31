<script lang="ts">
  import { SUITS, SYMBOLS, type Suit } from '../../lib/cards/deck';
  import { haptic } from '../../lib/haptics';
  import { cardSfx } from '../../lib/cards/sounds';
  import { unlockAudio } from '../../lib/sound';
  import { isRedSuit, SUIT_NAMES } from './labels';

  // Tactile 4-suit picker shown when a player selects a Wild 8.
  let { value, disabled = false, autoPlay = false, onpick }: {
    value: Suit | null;
    disabled?: boolean;
    autoPlay?: boolean;
    onpick: (suit: Suit) => void;
  } = $props();

  function choose(suit: Suit) {
    if (disabled) return;
    unlockAudio();
    cardSfx.slide();
    haptic.light();
    onpick(suit);
  }
</script>

<div class="picker pop-in" role="group" aria-label={autoPlay ? 'Pick a suit to play your Wild 8' : 'Choose the next suit'}>
  <span class="lbl">{autoPlay ? 'Wild 8 · Tap a suit to play' : 'Wild 8 · Pick next suit'}</span>
  <div class="suits">
    {#each SUITS as suit (suit)}
      {@const on = value === suit}
      <button
        type="button"
        class="suit-btn"
        class:red={isRedSuit(suit)}
        class:on
        {disabled}
        aria-pressed={on}
        data-tip={autoPlay ? `Play this 8 and switch the suit to ${SUIT_NAMES[suit]}` : `Switch the active suit to ${SUIT_NAMES[suit]}`}
        onclick={() => choose(suit)}
      >
        <i aria-hidden="true">{SYMBOLS[suit]}</i>
        <span>{SUIT_NAMES[suit]}</span>
      </button>
    {/each}
  </div>
</div>

<style>
  .picker {
    display: grid;
    gap: var(--s-2);
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--accent) 12%, var(--surface));
    border: 1.5px solid color-mix(in srgb, var(--accent) 45%, var(--line-strong));
  }
  .lbl {
    text-align: center;
    font: 800 0.88rem/1.2 var(--font-display);
    color: var(--text);
    letter-spacing: 0.01em;
  }
  .suits {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--s-2);
  }
  .suit-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-height: 52px;
    padding: 6px 4px;
    border-radius: var(--r-sm);
    border: 2px solid var(--card-edge);
    background: var(--card-face);
    color: var(--card-black);
    cursor: pointer;
    touch-action: manipulation;
    transition: transform var(--dur-fast) var(--ease-out), border-color var(--dur-fast) ease, box-shadow var(--dur-fast) ease;
  }
  .suit-btn.red {
    color: var(--card-red);
  }
  .suit-btn i {
    font-style: normal;
    font-size: 1.45rem;
    line-height: 1;
  }
  .suit-btn span {
    font-family: var(--font-display);
    font-size: max(min(var(--text-floor), calc(0.76rem / var(--text-scale))), 0.76rem);
    font-weight: 800;
    line-height: 1.1;
  }
  .suit-btn.on {
    border-color: var(--accent);
    transform: translateY(-2px);
    box-shadow: 0 0 0 2px var(--accent), 0 6px 14px color-mix(in srgb, var(--accent) calc(38% * var(--glow)), transparent);
  }
  .suit-btn:active:not(:disabled) {
    transform: scale(0.96);
  }
  .suit-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }
  @media (prefers-reduced-motion: reduce) {
    .suit-btn { transition: none; }
  }
</style>
