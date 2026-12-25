<script lang="ts">
  import Segmented from '../../components/Segmented.svelte';
  import type { Mode } from './store';

  let { mode, onmode }: { mode: Mode; onmode: (m: Mode) => void } = $props();
  const options: { value: Mode; label: string }[] = [{ value: 'solo', label: 'Solo' }, { value: 'together', label: 'Together' }, { value: 'versus', label: 'Versus' }];
</script>

<Segmented label="Mode" {options} bind:value={() => mode, onmode} />
