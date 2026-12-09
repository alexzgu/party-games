<script lang="ts">
  import type { PackName } from '../lib/packName.svelte';
  import { NAME_MAX } from '../lib/wizardAsk';

  // The pack's name on the review screen of a pack Fizzwick is making, in every game: his
  // suggestion fills it until the player types in it (a quiet note says the name is his, and a tap
  // selects it all to type over). Its placeholder is the name's own, so an emptied field saves
  // under exactly what it shows. A pack that saves with an icon (Heads Down.) shows it beside the
  // field, in the same row. `ahead`: the optional name on the request screen, before Fizzwick is
  // asked (`PackName.early`); left blank, he names it.
  let { name, icon = '', ahead = false }: { name: PackName; icon?: string; ahead?: boolean } = $props();

  let input: HTMLInputElement | undefined = $state();

  /** Brings the field into view and puts the cursor in it ("Rename" by Save). */
  export function focus(): void {
    if (!input) return;
    input.scrollIntoView({ block: 'center', behavior: 'smooth' });
    input.focus({ preventScroll: true });
    if (name.suggested) input.select();
  }

  function onfocus(e: FocusEvent & { currentTarget: HTMLInputElement }) {
    // Fizzwick's pick, untouched: one tap selects it all, so typing replaces it.
    if (!ahead && name.suggested) e.currentTarget.select();
  }
</script>

{#if ahead}
  <label class="name">
    <span>Pack name <span class="opt">(optional)</span></span>
    <input type="text" value={name.ahead} oninput={(e) => name.early(e.currentTarget.value)} placeholder="Leave blank for Fizzwick to name it" maxlength={NAME_MAX} autocomplete="off" enterkeyhint="done" />
  </label>
{:else}
  <label class="name">
    <span class="head">
      <span>Pack name</span>
      {#if name.suggested && !name.locked}<span class="pick">✨ Fizzwick’s pick · tap to rename</span>{/if}
    </span>
    <span class="row">
      {#if icon}<span class="icon" title="The pack's icon: change it in the pack's editor">{icon}</span>{/if}
      <input bind:this={input} type="text" value={name.value} oninput={(e) => name.type(e.currentTarget.value)} {onfocus} readonly={name.locked} placeholder={name.placeholder} maxlength={NAME_MAX} autocomplete="off" enterkeyhint="done" />
    </span>
  </label>
{/if}

<style>
  .name { display: flex; flex-direction: column; gap: var(--s-1); font-weight: 600; color: var(--text-dim); }
  .head { display: flex; align-items: baseline; gap: var(--s-2); min-width: 0; }
  .pick, .opt { font-weight: 500; font-size: 0.8rem; color: var(--text-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .row { display: flex; align-items: center; gap: var(--s-2); }
  .row input, .name > input { flex: 1; min-width: 0; color: var(--text); }
  .icon { flex: none; font-size: 1.4rem; line-height: 1; }
</style>
