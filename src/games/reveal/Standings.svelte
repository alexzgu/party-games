<script lang="ts">
  import FinalStandings from '../../components/room/FinalStandings.svelte';
  import type { PlayerView } from './view';

  let { players, rounds, you, size = 'md' }: {
    players: readonly PlayerView[];
    rounds: number;
    you?: string;
    size?: 'md' | 'lg';
  } = $props();
</script>

<FinalStandings
  {players}
  {you}
  {size}
  colors={['var(--c-reveal)', 'var(--c-gold)', 'var(--c-good)']}
  note="Faster guesses earn more points across {rounds} {rounds === 1 ? 'picture' : 'pictures'}."
/>
