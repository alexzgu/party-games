<script lang="ts">
  import type { Snippet } from 'svelte';
  import FacePicker from './FacePicker.svelte';
  import { autoFace } from '../lib/faces';
  import { myFace, setOwnFace } from '../lib/faces.svelte';

  // This phone's player's emoji as a button, beside the box their name is typed in (Settings, a
  // room's Join screen). Saved on the phone as it is picked.
  let { name, children }: { name: string; children: Snippet } = $props();
  let open = $state(false);
  const face = $derived(myFace(name));
</script>

<div class="row">
  <button type="button" class="face" aria-label="Your emoji: {face}. Change it" data-tip="Change your emoji" onclick={() => (open = true)}>{face}</button>
  {@render children()}
</div>
{#if open}<FacePicker name={name.trim() || 'you'} {face} auto={autoFace(name)} onpick={setOwnFace} onclose={() => (open = false)} />{/if}

<style>
  .row { display: flex; align-items: flex-end; gap: var(--s-2); }
  .row > :global(label) { flex: 1; min-width: 0; }
  .face {
    flex: none; width: 52px; height: 52px; padding: 0; border: 2px solid var(--line-strong); border-radius: 50%;
    background: var(--surface); font-size: 1.7rem; line-height: 1;
  }
  .face:active { background: var(--surface-hi); }
</style>
