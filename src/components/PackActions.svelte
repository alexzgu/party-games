<script lang="ts">
  import type { PackGameId } from '../app.config';
  import type { AnyPack } from '../lib/packfile';
  import type { ShareWait } from '../lib/shareWait';
  import ExportPack from './ExportPack.svelte';
  import SharePack from './SharePack.svelte';
  import Button from './Button.svelte';
  import RemakeButton from './RemakeButton.svelte';

  let { game, pack, waiting = '', onmarks, onreload, ondelete }: {
    game: PackGameId;
    /** The pack as the editor shows it (Share goes only when it is the pack as saved). */
    pack: AnyPack;
    /** The editor holds something not saved (`shareWaitNow`): Share waits until it is. */
    waiting?: ShareWait;
    /** The saved pack's share marks or description changed: update the copy on screen from it (`withMarksOf`). */
    onmarks?: (saved: AnyPack) => void;
    /** The saved pack changed somewhere else (another tab): show it as saved now, whole. */
    onreload?: (saved: AnyPack) => void;
    /** Asks to delete the pack; without it the editor has its own place for that. */
    ondelete?: () => void;
  } = $props();
</script>

<div class="actions">
  <ExportPack {game} {pack} />
  <SharePack {game} {pack} {waiting} {onmarks} {onreload} />
  <RemakeButton {game} id={pack.id} name={pack.name} />
  {#if ondelete}<Button variant="ghost" size="sm" onclick={ondelete}>Delete</Button>{/if}
</div>

<style>
  .actions { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--s-2); }
</style>
