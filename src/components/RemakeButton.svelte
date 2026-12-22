<script lang="ts">
  // "Adapt for another game" among a pack's own actions: a version of this pack for another game. It opens one
  // searchable list of every other pack game (the drop-down's search: lib/gamePicker.ts); choosing
  // one opens that game's maker with this pack attached (lib/remake.ts). The source is never changed.
  import type { PackGameId } from '../app.config';
  import Button from './Button.svelte';
  import Popup from './Popup.svelte';
  import { matching } from '../lib/gamePicker';
  import { go } from '../lib/router.svelte';
  import { remakePath, remakeTargets } from '../lib/remake';
  import { sfx } from '../lib/sound';

  let { game, id, name }: { game: PackGameId; id: string; name: string } = $props();

  let open = $state(false);
  let query = $state('');
  const shown = $derived(matching(remakeTargets(game), query));

  /** The popup goes to the page's end: inside a pack's details (masked at their fading edges) it would be cut off. */
  function toBody(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }

  function pick(to: PackGameId) {
    sfx.tap();
    open = false;
    go(remakePath(to, { game, id }));
  }
</script>

<Button variant="secondary" size="sm" onclick={() => { query = ''; open = true; }} tip="Choose a game to create a new pack. The original stays unchanged.">Adapt for another game</Button>
{#if open}
  <div use:toBody>
  <Popup title="Choose a game" onclose={() => (open = false)}>
    <p class="faint lead">Create a new pack based on <b>{name}</b>. The original stays unchanged.</p>
    <input bind:value={query} type="text" inputmode="search" placeholder="Search games" aria-label="Search games" autocomplete="off" enterkeyhint="go"
      onkeydown={(e) => { if (e.key === 'Enter' && shown[0]) { e.preventDefault(); pick(shown[0].id); } }} />
    <ul class="list" aria-label="Games">
      {#each shown as o (o.id)}
        <li style:--tint={o.accent}>
          <button type="button" onclick={() => pick(o.id)}>
            <span class="emoji" aria-hidden="true">{o.emoji}</span>
            <span class="name">{o.name}</span>
            {#if o.instant}<span class="note" title="Made at once from its words, no wizard">instant</span>{/if}
          </button>
        </li>
      {:else}
        <li class="none">No games match.</li>
      {/each}
    </ul>
  </Popup>
  </div>
{/if}

<style>
  .lead { margin: 0 0 var(--s-2); font-size: 0.9rem; }
  input { width: 100%; min-height: var(--tap-sm); }
  .list { list-style: none; margin: var(--s-2) 0 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  li { border-radius: var(--r-sm); border-left: 4px solid var(--tint, transparent); }
  li:hover { background: var(--overlay-strong); }
  button {
    width: 100%; min-height: var(--tap-sm); display: flex; align-items: center; gap: var(--s-3); padding: 0 var(--s-3);
    border: 0; background: transparent; color: var(--text); font-weight: 700; text-align: left; border-radius: var(--r-sm);
  }
  .emoji { flex: none; font-size: 1.3rem; width: 1.6rem; text-align: center; }
  .name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .note { flex: none; font-size: 0.8rem; font-weight: 600; color: var(--text-dim); }
  .none { padding: var(--s-3); color: var(--text-dim); font-weight: 600; border: 0; }
</style>
