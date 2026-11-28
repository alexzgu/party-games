<script lang="ts">
  import VoteSeats from '../../components/room/VoteSeats.svelte';
  import type { View } from './view';

  // The room's players with where each stands (components/room/VoteSeats.svelte).
  let { v, online, onkick, scores = false }: { v: View; online?: ReadonlySet<string>; onkick?: (pid: string) => void; scores?: boolean } = $props();
</script>

<VoteSeats players={v.players} voted={v.phase === 'vote' ? v.voted ?? [] : undefined} {online} {onkick} {scores} />
