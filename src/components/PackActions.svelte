<script lang="ts">
  import type { PackGameId } from '../app.config';
  import type { AnyPack } from '../lib/packfile';
  import ExportPack from './ExportPack.svelte';
  import SharePack from './SharePack.svelte';
  import RemakeButton from './RemakeButton.svelte';

  let { game, pack, unsaved = false, onmarks, onreload }: {
    game: PackGameId;
    /** The pack as the editor shows it (Share goes only when it is the pack as saved). */
    pack: AnyPack;
    /** The editor holds a change its save could not store: Share waits until it is saved. */
    unsaved?: boolean;
    /** The saved pack's share marks or description changed: update the copy on screen from it (`withMarksOf`). */
    onmarks?: (saved: AnyPack) => void;
    /** The saved pack changed somewhere else (another tab): show it as saved now, whole. */
    onreload?: (saved: AnyPack) => void;
  } = $props();
</script>

<div class="actions">
  <ExportPack {game} {pack} />
  <SharePack {game} {pack} {unsaved} {onmarks} {onreload} />
  <RemakeButton {game} id={pack.id} name={pack.name} />
</div>

<style>
  .actions { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--s-2); }
</style>
