<script lang="ts">
  import DuetRoom from '../../components/room/DuetRoom.svelte';
  import { brokerFromAddress } from '../../lib/room/broker';
  import { Duet } from '../../lib/room/duet.svelte';
  import { route } from '../../lib/router.svelte';
  import Duo from './Duo.svelte';
  import RulesText from './RulesText.svelte';
  import type { DuoMode } from './duo';
  import { loadMode, saveMode } from './store';

  let { joining }: { joining: boolean } = $props();
  brokerFromAddress(route.params);
  const duet = new Duet('snake');
  let mode = $state<DuoMode>(loadMode() === 'versus' ? 'versus' : 'together');
</script>

<div style:--accent="var(--c-snake)" style:display="contents">
  <DuetRoom game="snake" {duet} {joining} rules={RulesText}>
    <Duo {mode} {duet} onmode={(m) => { if (m === 'solo') return; mode = m; if (!joining) saveMode(m); }} />
  </DuetRoom>
</div>
