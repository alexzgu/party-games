<script lang="ts">
  import ListPackEditor from '../../components/ListPackEditor.svelte';
  import { customLikely, likelyPacks } from '../../lib/packs/likely';
  import { LIKELY_LISTS } from './rules';
  import { FIX, MORE_RANGE, WIZARD } from './generate';

  // One Most Likely To pack: its prompts (components/ListPackEditor.svelte).
  let { id, onback }: { id: string; onback: () => void } = $props();
</script>

<ListPackEditor game="likely" {id} specs={LIKELY_LISTS} store={customLikely} packs={likelyPacks} wizard={WIZARD} fix={FIX} moreRange={MORE_RANGE}
  steerHint="e.g. more about travel, more chaotic" addLabel="+ Prompt" {onback} />
