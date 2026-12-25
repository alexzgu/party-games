<script lang="ts">
  import { deviceFor } from '../../lib/room/devices.svelte';
  import type { DeviceKind } from '../../lib/device';

  // After a player's name on the host screen: whether they joined on a phone, tablet, computer or
  // TV. Nothing for a bot, someone away, or on a player's own phone.
  let { pid }: { pid: string } = $props();
  const kind = $derived(deviceFor(pid));
  const LABEL: Record<DeviceKind, string> = { phone: 'On a phone', tablet: 'On a tablet', computer: 'On a computer', tv: 'On a TV' };
  const SHAPE: Record<DeviceKind, string> = {
    phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2',
    tablet: 'M5 3h14a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM10.5 18h3',
    computer: 'M5 5h14v10H5zM2 19h20',
    tv: 'M3 7h18v12H3zM8 3l4 4 4-4',
  };
</script>

{#if kind}<svg class="device" viewBox="0 0 24 24" role="img" aria-label={LABEL[kind]}><title>{LABEL[kind]}</title><path d={SHAPE[kind]} /></svg>{/if}

<style>
  .device {
    display: inline-block; width: 1em; height: 1em; margin-left: 0.4em; vertical-align: -0.12em;
    fill: none; stroke: var(--text-dim); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round;
  }
</style>
