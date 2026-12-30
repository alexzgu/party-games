<script lang="ts">
  // Tactile flip-tile for one character or photo on the "Who's That?" board.
  import Portrait from './Portrait.svelte';
  import type { BoardFace } from './logic';

  let {
    face,
    flipped = false,
    selected = false,
    mode = 'flip',
    disabled = false,
    tip,
    onclick,
  }: {
    face: BoardFace;
    flipped?: boolean;
    selected?: boolean;
    /** 'flip': normal play; 'pick': choosing your secret; 'guess': making final accusation. */
    mode?: 'flip' | 'pick' | 'guess';
    disabled?: boolean;
    tip?: string;
    onclick?: () => void;
  } = $props();

  const ariaLabel = $derived(
    mode === 'pick'
      ? `Pick ${face.name} as your secret face${selected ? ', selected' : ''}`
      : mode === 'guess'
        ? `Guess ${face.name}${selected ? ', selected' : ''}`
        : `${face.name}, ${flipped ? 'flipped down' : 'standing up'}`,
  );
</script>

<button
  type="button"
  class="tile"
  class:flipped
  class:selected
  class:picking={mode === 'pick'}
  class:guessing={mode === 'guess'}
  aria-pressed={mode === 'flip' ? flipped : selected}
  aria-label={ariaLabel}
  data-tip={tip ?? (mode === 'pick' ? 'Pick this face as your secret' : mode === 'guess' ? 'Accuse this face' : 'Tap to flip this face down or back up')}
  {disabled}
  {onclick}
>
  <span class="art">
    {#if face.char}
      <Portrait char={face.char} />
    {:else if face.photoUrl}
      <img src={face.photoUrl} alt="" loading="lazy" decoding="async" />
    {/if}
    {#if flipped}
      <span class="x-badge" aria-hidden="true">✕</span>
    {:else if selected}
      <span class="pick-badge" aria-hidden="true">{mode === 'guess' ? '?' : '★'}</span>
    {/if}
  </span>
  <span class="name">{face.name}</span>
</button>

<style>
  .tile {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 3px;
    min-width: 44px;
    min-height: 44px;
    padding: 4px 4px 5px;
    border-radius: var(--r-sm);
    border: 2px solid var(--line-strong);
    background: var(--surface);
    color: var(--text);
    text-align: center;
    transition: transform var(--dur-fast) var(--ease-out), border-color var(--dur-fast) ease, background var(--dur-fast) ease, opacity var(--dur) ease;
  }
  .tile:active:not(:disabled) {
    transform: scale(0.95);
  }
  .tile:focus-visible {
    outline: 3px solid var(--accent);
    outline-offset: 2px;
  }
  .tile:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .art {
    position: relative;
    width: 100%;
    aspect-ratio: 1 / 1;
    border-radius: calc(var(--r-sm) - 3px);
    overflow: hidden;
    background: var(--bg-sunk);
  }
  .art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .name {
    font-family: var(--font-display);
    font-weight: 700;
    font-size: max(min(var(--text-floor), calc(0.78rem / var(--text-scale))), 0.78rem);
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 0 2px;
  }

  /* Flipped down: dimmed + grayscale + crisp X badge so color is never the only signal */
  .flipped {
    background: var(--bg-sunk);
    border-color: var(--line);
    border-style: dashed;
  }
  .flipped .art :global(.portrait),
  .flipped .art img {
    opacity: 0.18;
    filter: grayscale(0.95);
    transform: scale(0.94);
    transition: opacity var(--dur) ease, filter var(--dur) ease, transform var(--dur) var(--ease-out);
  }
  .flipped .name {
    color: var(--text-faint);
    text-decoration: line-through;
  }
  .x-badge {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 1.5rem;
    color: var(--text-dim);
    text-shadow: 0 1px 4px color-mix(in srgb, var(--shade) 40%, transparent);
  }

  /* Highlight states for picking secret or accusing */
  .picking:hover:not(:disabled),
  .selected {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 18%, var(--surface));
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 35%, transparent);
  }
  .guessing:not(.flipped) {
    border-color: color-mix(in srgb, var(--c-gold) 65%, var(--line-strong));
  }
  .guessing.selected {
    border-color: var(--c-gold);
    background: color-mix(in srgb, var(--c-gold) 22%, var(--surface));
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--c-gold) 45%, transparent);
  }
  .pick-badge {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--accent);
    color: var(--on-accent);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.8rem;
    box-shadow: 0 2px 6px color-mix(in srgb, var(--shade) 45%, transparent);
  }
  .guessing .pick-badge {
    background: var(--c-gold);
    color: #120d24;
  }

  @media (prefers-reduced-motion: reduce) {
    .tile,
    .flipped .art :global(.portrait),
    .flipped .art img {
      transition: none;
    }
  }
</style>
