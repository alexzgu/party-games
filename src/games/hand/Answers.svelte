<script lang="ts">
  import Face from '../../components/Face.svelte';
  import Filled from './Filled.svelte';
  import type { Answer } from './view';

  // The played answers as filled-in prompts, read-only: the host screen and the phones of
  // everyone not choosing. At the reveal each shows who played it (and the votes, after a vote).
  let { prompt, answers, spotlight = null, winners, votes, noun = 'vote', mine, name, size = 'md' }: {
    prompt: string; answers: Answer[]; spotlight?: number | null; /** The scoring answers, at the reveal. */ winners?: number[];
    votes?: number[]; /** What `votes` counts: "vote" or "pick". */ noun?: string; mine?: number[]; name: (pid: string) => string; size?: 'md' | 'lg';
  } = $props();
</script>

<ol class="answers {size}" class:dimmed={spotlight !== null && !winners}>
  {#each answers as a, i (i)}
    <li class:on={spotlight === i} class:won={winners?.includes(i)}>
      <Filled {prompt} answers={a.texts} />
      {#if a.by || mine?.includes(i) || votes}
        <p class="by">
          {#if winners?.includes(i)}<b>Winner ·</b>{/if}
          {#if a.by}<Face name={name(a.by)} />{name(a.by)}{:else if mine?.includes(i)}Yours{/if}
          {#if votes}· {votes[i]} {votes[i] === 1 ? noun : `${noun}s`}{/if}
        </p>
      {/if}
    </li>
  {/each}
</ol>

<style>
  .answers {
    list-style: none; padding: 0; margin: 0; display: grid; gap: var(--s-2);
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
    --mark-bg: color-mix(in srgb, var(--accent) 26%, var(--surface)); --mark-text: var(--text);
  }
  li {
    display: grid; align-content: space-between; gap: var(--s-2); padding: var(--s-3) var(--s-4);
    border: 2px solid var(--line); border-radius: var(--r-lg); background: var(--surface);
    font: 700 1.05rem / 1.3 var(--font-display);
    transition: opacity var(--dur) ease, border-color var(--dur) ease, transform var(--dur) var(--ease-out);
  }
  .lg li { font-size: clamp(1.05rem, calc(2.2vw * var(--text-scale)), 2rem); }
  .lg { grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr)); }
  .dimmed li:not(.on) { opacity: 0.55; }
  li.on { border-color: var(--accent); transform: translateY(-2px); }
  li.won { border-color: var(--accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 40%, transparent); }
  .by { font: 600 0.95rem / 1.2 var(--font-body); color: var(--text-dim); }
  .lg .by { font-size: clamp(0.9rem, calc(1.4vw * var(--text-scale)), 1.25rem); }
  .by b { color: var(--accent); }
  @media (prefers-reduced-motion: reduce) { li.on { transform: none; } }
</style>
