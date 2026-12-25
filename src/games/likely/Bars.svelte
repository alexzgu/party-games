<script lang="ts">
  import Face from '../../components/Face.svelte';
  import type { Tally } from './logic';
  import { voteCount } from './labels';

  // The reveal: every player in the game with their votes as a bar, most first, the top-voted
  // marked. Counts only, never who voted for whom. `mine` marks this phone's own pick.
  let { tally, name, mine, size = 'md' }: { tally: Tally; name: (pid: string) => string; mine?: string; size?: 'sm' | 'md' | 'lg' } = $props();
  const most = $derived(Math.max(1, tally.counts[0]?.votes ?? 0));
</script>

<ol class="bars {size}" class:two={tally.counts.length > 6}>
  {#each tally.counts as c (c.pid)}
    <li class:top={tally.top.includes(c.pid)}>
      <span class="who"><Face name={name(c.pid)} />{name(c.pid)}{#if c.pid === mine}<em> · your pick</em>{/if}</span>
      <span class="track"><span class="fill" style:width="{(100 * c.votes) / most}%"></span></span>
      <b aria-label={voteCount(c.votes)}>{c.votes}</b>
    </li>
  {/each}
</ol>

<style>
  .bars { list-style: none; padding: 0; margin: 0; display: grid; gap: var(--s-1) var(--s-4); }
  li { display: grid; grid-template-columns: minmax(0, 12.5em) minmax(0, 1fr) 2ch; align-items: center; gap: var(--s-2); min-width: 0; }
  .who { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-dim); }
  .who em { font-style: normal; color: var(--accent); font-weight: 700; }
  .top .who { color: var(--text); font-weight: 800; }
  .track { height: 0.9em; border-radius: var(--r-pill); background: var(--surface); overflow: hidden; }
  .fill { display: block; height: 100%; border-radius: inherit; background: var(--line-strong); }
  .top .fill { background: var(--accent); }
  b { font: 800 1em / 1 var(--font-display); text-align: right; }
  .sm li { grid-template-columns: minmax(0, 7.5em) minmax(0, 1fr) 2ch; font-size: 0.92rem; }
  .lg { font-size: clamp(1rem, calc(1.7vw * var(--text-scale)), 1.5rem); gap: var(--s-2) var(--s-5); }
  .lg.two { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-flow: column; grid-template-rows: repeat(6, auto); }
  @media (max-width: 700px) { .lg.two { grid-template-columns: minmax(0, 1fr); grid-auto-flow: row; grid-template-rows: none; } }
</style>
