<script lang="ts">
  // Who's That? — Two players, a phone each, over DuetRoom (PeerJS loaded lazily only here).
  // TwoMatch mounts inside DuetRoom so a guest leaving/rejoining always starts a fresh match.
  import DuetRoom from '../../components/room/DuetRoom.svelte';
  import { brokerFromAddress } from '../../lib/room/broker';
  import { Duet } from '../../lib/room/duet.svelte';
  import { route } from '../../lib/router.svelte';
  import RulesText from './RulesText.svelte';
  import TwoMatch from './TwoMatch.svelte';

  let { joining }: { joining: boolean } = $props();
  brokerFromAddress(route.params);
  const duet = new Duet('who');
</script>

<div style:--accent="var(--c-who)" style:display="contents">
  <DuetRoom game="who" {duet} {joining} rules={RulesText}>
    <TwoMatch {duet} />
  </DuetRoom>
</div>
