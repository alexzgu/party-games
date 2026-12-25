<script lang="ts">
  import Button from '../Button.svelte';
  import Segmented from '../Segmented.svelte';
  import { botLevel, type BotLevel } from '../../lib/room/botLevel.svelte';

  // Host lobby: seats a bot (a pretend phone this screen plays), for trying a game without a
  // phone for every seat. `onadd` returns why the room refused it, or null.
  // `levels`, `bots`: in a game with easy and hard bots, the choice, once there is a bot.
  let { onadd, full, levels = false, bots = 0 }: { onadd: () => string | null; full: boolean; levels?: boolean; bots?: number } = $props();
  const LEVELS: { value: BotLevel; label: string; tip: string }[] = [{ value: 'easy', label: 'Easy', tip: 'Bots make beginner mistakes' }, { value: 'hard', label: 'Hard', tip: 'Bots play as well as they can' }];
  let why = $state('');
  let clear: ReturnType<typeof setTimeout> | undefined;

  function add() {
    why = onadd() ?? '';
    clearTimeout(clear);
    if (why) clear = setTimeout(() => (why = ''), 4000);
  }
</script>

<div class="add">
  <Button size="sm" variant="secondary" disabled={full} onclick={add} tip="Adds a pretend player that this screen plays">🤖 Add bot</Button>
  {#if levels && bots}<div class="levels"><Segmented label="How well bots play" options={LEVELS} bind:value={() => botLevel.now, (l) => botLevel.set(l)} /></div>{/if}
  {#if why}<span class="why" role="status">{why}</span>{/if}
</div>

<style>
  .add { display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; }
  .levels { width: 190px; }
  .why { color: var(--text-dim); font-size: 0.9rem; }
</style>
