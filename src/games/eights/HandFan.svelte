<script lang="ts">
  import CardFan from '../../components/cards/CardFan.svelte';
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import { cardName, type Card } from '../../lib/cards/deck';
  import { fanLayout } from '../../lib/cards/fan';
  import { comeFrom, spot } from '../../lib/cards/fly';

  // Renders a player's hand. Delegates to shared CardFan when every card in the hand is distinct
  // (all 2–5 player games and most 6–8 player hands); when a 6–8 player double-deck hand holds two
  // identical cards, renders the exact same fan layout keyed by card + copy index so Svelte never
  // hits duplicate keys.
  let { cards = [], selectedIndex = null, size = 'lg', onpick, disabled = false, label = 'Your hand', owner, origin }: {
    cards?: readonly Card[];
    selectedIndex?: number | null;
    size?: 'sm' | 'md' | 'lg';
    onpick?: (index: number) => void;
    disabled?: boolean;
    label?: string;
    owner?: string;
    origin?: (card: Card) => string | undefined;
  } = $props();

  const hasDuplicates = $derived(new Set(cards).size !== cards.length);
  const selectedCards = $derived(
    selectedIndex !== null && cards[selectedIndex] !== undefined ? [cards[selectedIndex]] : [],
  );

  // For duplicate-card hands, compute stable per-copy keys ("card:occ").
  const entries = $derived.by(() => {
    const seen = new Map<Card, number>();
    return cards.map((card, idx) => {
      const occ = seen.get(card) ?? 0;
      seen.set(card, occ + 1);
      return { key: `${card}:${occ}`, card, idx };
    });
  });

  let room = $state(0);
  let w = $state(0);
  const fan = $derived(fanLayout(cards.length, room, w, !!onpick));
</script>

{#if !hasDuplicates}
  <CardFan
    {cards}
    selected={selectedCards}
    {size}
    onpick={onpick ? (card) => { const idx = cards.indexOf(card); if (idx >= 0) onpick(idx); } : undefined}
    {disabled}
    {label}
    {owner}
    {origin}
  />
{:else}
  <div class="fan" class:interactive={!!onpick} bind:clientWidth={room} use:spot={owner ? `seat:${owner}` : undefined}>
    <span class="probe {size}" bind:offsetWidth={w}></span>
    <ul aria-label={label} style:width="{fan.width}px" style:height="{fan.height}px">
      {#each entries as entry, i (entry.key)}
        {@const on = selectedIndex === entry.idx}
        <li
          class:on
          use:spot={`card:${entry.card}`}
          use:comeFrom={{ from: [origin?.(entry.card) ?? ''] }}
          style:--i={i}
          style:left="{(i % fan.perRow) * fan.strip}px"
          style:top="{Math.floor(i / fan.perRow) * fan.step}px"
        >
          {#if onpick}
            <button
              type="button"
              aria-label={cardName(entry.card)}
              aria-pressed={on}
              {disabled}
              onclick={() => onpick(entry.idx)}
            ><PlayingCard card={entry.card} {size} named={false} /></button>
          {:else}
            <PlayingCard card={entry.card} {size} />
          {/if}
        </li>
      {/each}
    </ul>
  </div>
{/if}

<style>
  .fan { position: relative; width: 100%; }
  .interactive { padding: 18px 0 4px; }
  .probe { position: absolute; visibility: hidden; width: var(--card-w-md); height: 0; }
  .probe.sm { width: var(--card-w-sm); }
  .probe.lg { width: var(--card-w-lg); }
  ul { position: relative; list-style: none; margin: var(--s-2) auto 0; padding: 0; }
  li { position: absolute; transition: transform var(--dur-fast) var(--ease-out), left var(--dur) var(--ease-out), top var(--dur) var(--ease-out); animation: dealt var(--dur-slow) var(--ease-out) backwards; animation-delay: calc(var(--i) * 32ms); }
  li.on { transform: translateY(-16px); }
  @keyframes dealt { from { translate: 0 -160px; rotate: -14deg; opacity: 0; } }
  @media (hover: hover) { button:not(:disabled):hover { translate: 0 -3px; } }
  li.on :global(.card) { outline: 3px solid var(--accent); outline-offset: 1px; box-shadow: 0 8px 16px color-mix(in srgb, var(--shade) 45%, transparent); }
  @media (prefers-reduced-motion: reduce) { li { animation: none; transition: none; } }
  button { display: block; min-width: 44px; min-height: 44px; padding: 0; border: 0; background: none; border-radius: var(--r-sm); cursor: pointer; }
  button:disabled { cursor: default; }
</style>
