<script lang="ts">
  import { cardOf } from '../../lib/cards/deck';
  import PlayingCard from '../cards/PlayingCard.svelte';
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    { title: 'Build down, red on black', note: 'Drag a card or just tap it. What lies on it comes along.', art: buildStep },
    { title: 'Turn cards over', note: 'Free the face-down ones. Stuck? Tap the stock for more.', art: turnStep },
    { title: 'Send them home', note: 'Each suit goes up from its ace to its king. All 52 home and you win.', art: homeStep },
  ];
</script>

{#snippet buildStep()}<div class="art"><div class="stack"><PlayingCard card={cardOf(7, 'spades')} named={false} /><span class="six"><PlayingCard card={cardOf(6, 'hearts')} named={false} /></span></div></div>{/snippet}
{#snippet turnStep()}<div class="art"><div class="row"><PlayingCard /><b>→</b><PlayingCard card={cardOf(13, 'diamonds')} named={false} /></div></div>{/snippet}
{#snippet homeStep()}<div class="art"><div class="row">{#each [1, 2, 3] as r (r)}<PlayingCard card={cardOf(r, 'clubs')} named={false} />{/each}<b>… K</b></div></div>{/snippet}

<GuideSteps summary="The classic. Sort the whole deck by suit, ace to king." {steps} />

<style>
  .art { width: 100%; height: 100%; display: grid; place-items: center; }
  .row { display: flex; align-items: center; gap: 8px; }
  .row b { font-family: var(--font-display); font-size: 1.3rem; }
  .stack { position: relative; margin-bottom: 22px; }
  .six { position: absolute; top: 22px; left: 0; animation: six 2.6s ease-in-out infinite; }
  @keyframes six { 0%, 15% { transform: translate(80px, -6px); } 55%, 100% { transform: none; } }
  @media (prefers-reduced-motion: reduce) { .six { animation: none; } }
</style>
