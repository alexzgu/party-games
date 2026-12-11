<script lang="ts">
  import ListPackMake from '../../components/ListPackMake.svelte';
  import { likelyPacks } from '../../lib/packs/likely';
  import { LIKELY_LISTS } from './rules';
  import { FIX, MAKE_RANGE, THEME_CHIPS, WIZARD } from './generate';

  // "Make a pack" for Most Likely To: paste prompts or ask the wizard (components/ListPackMake.svelte).
  let { onsaved, onback }: { onsaved: (ids: string[]) => void; onback: () => void } = $props();
</script>

<ListPackMake game="likely" specs={LIKELY_LISTS} packs={likelyPacks} wizard={WIZARD} fix={FIX} range={MAKE_RANGE} chips={THEME_CHIPS}
  route={() => 'prompts'} pasteLabel={'One prompt per line: what follows "Who’s most likely to"'}
  pastePlaceholder={"forget their own birthday\ntext the wrong person\nbecome a cult leader by accident"}
  defaultName="My prompts" requestHint="e.g. road trip disasters and airport chaos" {onsaved} {onback} />
