<script lang="ts">
  import FinalStandings from '../../components/room/FinalStandings.svelte';
  import type { View } from './view';

  // The end: who won (ties share a place) and the standings (components/room/FinalStandings.svelte).
  let { v, you, size = 'md' }: { v: View; you?: string; size?: 'md' | 'lg' } = $props();
</script>

<FinalStandings players={v.players} {you} {size} colors={['var(--c-choice-a)', 'var(--c-choice-b)', 'var(--c-gold)']}
  note="A point each time you were on the bigger side, over {v.count} {v.count === 1 ? 'question' : 'questions'}." />
