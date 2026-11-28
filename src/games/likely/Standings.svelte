<script lang="ts">
  import FinalStandings from '../../components/room/FinalStandings.svelte';
  import type { View } from './view';

  // The end: who won (ties share a place) and the standings (components/room/FinalStandings.svelte).
  let { v, you, size = 'md' }: { v: View; you?: string; size?: 'md' | 'lg' } = $props();
</script>

<FinalStandings players={v.standings ?? []} {you} {size} colors={['var(--c-likely)', 'var(--c-gold)', 'var(--c-good)']}
  note="A point each time you voted with the room, over {v.count} {v.count === 1 ? 'prompt' : 'prompts'}." />
