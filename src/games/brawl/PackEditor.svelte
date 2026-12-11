<script lang="ts">
  import ListPackEditor from '../../components/ListPackEditor.svelte';
  import { brawlPacks, customBrawl } from '../../lib/packs/brawl';
  import { BRAWL_LISTS } from './rules';
  import { FIX, MORE_RANGE, WIZARD } from './generate';

  // One Doodle Brawl pack: its titles (components/ListPackEditor.svelte).
  let { id, onback }: { id: string; onback: () => void } = $props();
</script>

<ListPackEditor game="brawl" {id} specs={BRAWL_LISTS} store={customBrawl} packs={brawlPacks} wizard={WIZARD} fix={FIX} moreRange={MORE_RANGE}
  steerHint="e.g. more about work, sillier" addLabel="+ Title" {onback} />
