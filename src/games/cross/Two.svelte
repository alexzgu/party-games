<script lang="ts">
  import DuetRoom from '../../components/room/DuetRoom.svelte';
  import { brokerFromAddress } from '../../lib/room/broker';
  import { Duet } from '../../lib/room/duet.svelte';
  import { route } from '../../lib/router.svelte';
  import Play from './Play.svelte';
  import RulesText from './RulesText.svelte';

  let { joining }: { joining: boolean } = $props();
  brokerFromAddress(route.params);
  const duet = new Duet('cross');
</script>

<div style:--accent="var(--c-cross)" style:display="contents">
  <DuetRoom game="cross" {duet} {joining} rules={RulesText}><Play {duet} /></DuetRoom>
</div>
