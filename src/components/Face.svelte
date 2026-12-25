<script lang="ts">
  import { faceOf } from '../lib/faces.svelte';

  // A player's emoji in front of their name in a line of text. Nothing when the name already has it (a bot's 🤖).
  let { name }: { name: string } = $props();
  const face = $derived(faceOf(name));
</script>

{#if name && !name.includes(face)}<span class="face" aria-hidden="true">{face}</span>{/if}

<style>
  .face { margin-right: 0.35em; font-style: normal; font-weight: 400; }
</style>
