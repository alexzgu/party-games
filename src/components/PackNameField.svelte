<script lang="ts">
  import type { PackName } from '../lib/packName.svelte';
  import { NAME_MAX } from '../lib/wizardAsk';

  // The pack's name on the review screen of a pack Fizzwick is making, in every game: his
  // suggestion fills it until the player types in it. Its placeholder is the name's own, so an
  // emptied field saves under exactly what it shows. A pack that saves with an icon (Heads Down.)
  // shows it beside the field, in the same row.
  let { name, icon = '' }: { name: PackName; icon?: string } = $props();
</script>

<label class="name">
  <span>Pack name</span>
  <span class="row">
    {#if icon}<span class="icon" title="The pack's icon: change it in the pack's editor">{icon}</span>{/if}
    <input type="text" value={name.value} oninput={(e) => name.type(e.currentTarget.value)} readonly={name.locked} placeholder={name.placeholder} maxlength={NAME_MAX} autocomplete="off" enterkeyhint="done" />
  </span>
</label>

<style>
  .name { display: flex; flex-direction: column; gap: var(--s-1); font-weight: 600; color: var(--text-dim); }
  .row { display: flex; align-items: center; gap: var(--s-2); }
  .row input { flex: 1; min-width: 0; color: var(--text); }
  .icon { flex: none; font-size: 1.4rem; line-height: 1; }
</style>
