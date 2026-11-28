<script lang="ts">
  import { untrack } from 'svelte';
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import PackList from '../../components/PackList.svelte';
  import RulesCard from '../../components/RulesCard.svelte';
  import { likelyPacks } from '../../lib/content';
  import { COUNTS, VOTE_TIMES } from './logic';
  import { DEFAULT_SETTINGS } from './state';
  import { keptPicks } from '../../lib/lend';
  import { loadSettings } from './store';
  import { host } from './host.svelte';
  import { packEntry } from './find';
  import { roomPrompts } from './pack';

  // The room's settings, a pack page: prompt packs on the page (built-in, made, imported or from
  // the Community), prompts per game and seconds to vote behind the Rules row over Done. Saved on
  // this device at once and into the lobby's game; a game already running keeps its own. One phone
  // reads the same picks.
  let { onback, onedit, onmake }: { onback: () => void; onedit: (id: string) => void; onmake: () => void } = $props();

  let packs = $state.raw(likelyPacks());
  const s = loadSettings();
  let count = $state(s.count);
  let seconds = $state(s.seconds);
  // svelte-ignore state_referenced_locally
  let selected = $state(keptPicks(packs, s.packs, DEFAULT_SETTINGS.packs));
  const locked = host.game !== null && host.game.phase !== 'lobby';

  $effect(() => {
    const next = { count, seconds, packs: $state.snapshot(selected) };
    untrack(() => { if (next.packs.length) host.settings(next); });
  });

  // What a game would ask from: the picks' prompts, one per prompt.
  const prompts = $derived(selected.length ? roomPrompts(packs, selected).length : 0);
  const summary = $derived(`${count} prompts · ${seconds ? `${seconds} s to vote` : 'No time limit'}`);
</script>

<Screen fill title="Room settings" {onback}>
  <PackList game="likely" entries={packs.map(packEntry)} bind:selected title="Prompt packs" noun="prompts" placeholder="Search packs and prompts"
    makeHint="Paste prompts or ask the wizard" keepOnImport {onedit} {onmake} onimported={() => (packs = likelyPacks())}>
    {#snippet notice()}
      {#if locked}<p class="note">A game is running: these apply to the next one.</p>{/if}
      {#if selected.length && prompts < count}<p class="note">{prompts} {prompts === 1 ? 'prompt' : 'prompts'} picked: a game will have {prompts}.</p>{/if}
    {/snippet}
  </PackList>
  {#snippet actions()}
    <RulesCard compact {summary}>
      <div class="opt">
        <span class="label">Prompts per game</span>
        <Segmented label="Prompts per game" bind:value={count} options={COUNTS.map((v) => ({ value: v as number, label: `${v}` }))} />
      </div>
      <div class="opt">
        <span class="label">Seconds to vote</span>
        <Segmented label="Seconds to vote" bind:value={seconds} options={VOTE_TIMES.map((v) => ({ value: v as number, label: v ? `${v}` : 'No limit' }))} />
        <span class="hint">With no limit, the host reveals when ready (or when everyone has voted).</span>
      </div>
    </RulesCard>
    <Button size="lg" onclick={onback} disabled={!selected.length}>{selected.length ? 'Done' : 'Pick packs'}</Button>
  {/snippet}
</Screen>

<style>
  .opt { display: flex; flex-direction: column; gap: var(--s-2); background: var(--surface); border-radius: var(--r-md); padding: var(--s-3) var(--s-3) var(--s-3) var(--s-4); }
  .label { font-weight: 700; }
  .hint { color: var(--text-faint); font-size: 0.88rem; }
  .note { margin-bottom: var(--s-3); padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: color-mix(in srgb, var(--c-pass) 14%, var(--surface)); font-weight: 600; }
</style>
