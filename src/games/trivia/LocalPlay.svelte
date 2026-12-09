<script lang="ts">
  import { sfx } from '../../lib/sound';
  import { CHOICES, type Choice } from './logic';
  import { MARKS, gain } from './labels';
  import type { View } from './view';

  // Compact host-device answer pad embedded in the stage when the host is also playing.
  // Anti-peek: the moment an option is tapped, the buttons vanish and only a neutral locked-in
  // badge appears so nobody glancing at the shared screen can see which choice the host picked.
  let { v, pid, remaining, onanswer }: {
    v: View; pid: string; remaining: number | null; onanswer: (c: Choice) => void;
  } = $props();

  const me = $derived(v.players.find((p) => p.pid === pid));
  let lockedAt = $state<number | null>(null);
  const locked = $derived(v.phase === 'answer' && (v.mine !== undefined || lockedAt === v.at));
  const timeUp = $derived(v.phase === 'answer' && !v.paused && remaining !== null && remaining <= 0);
  const gained = $derived(v.result?.gains.find((g) => g.pid === pid)?.points ?? 0);

  function pick(c: Choice) {
    if (v.phase !== 'answer' || v.paused || locked || timeUp) return;
    sfx.tap();
    lockedAt = v.at;
    onanswer(c);
  }
</script>

{#if v.phase === 'answer' && v.answers}
  <section class="local" aria-label="Your answer">
    <div class="bar">
      <span class="who">Playing as <b>{me?.name ?? 'Host'}</b></span>
      {#if locked}
        <span class="badge" role="status">✓ Answer locked in</span>
      {:else if timeUp}
        <span class="note" role="status">Time’s up!</span>
      {:else if v.paused}
        <span class="note" role="status">Paused</span>
      {:else}
        <span class="note">Tap to answer — hides right away</span>
      {/if}
    </div>
    {#if !locked && !timeUp}
      <div class="pad" role="group" aria-label="Choose your answer">
        {#each CHOICES as c (c)}
          <button
            class="pick a{c + 1}"
            disabled={v.paused}
            aria-label="{MARKS[c]}: {v.answers[c]}"
            onclick={() => pick(c)}
          >
            <span class="letter">{MARKS[c]}</span>
            <span class="label">{v.answers[c]}</span>
          </button>
        {/each}
      </div>
    {/if}
  </section>
{:else if v.phase === 'reveal' && v.result}
  <section class="local reveal" class:win={gained > 0} aria-label="Your result">
    <div class="bar">
      <span class="who"><b>{me?.name ?? 'Host'}</b>{#if me} · {me.score} pts{/if}</span>
      {#if gained > 0}
        <span class="verdict good" role="status">✓ {gain(gained)} pts</span>
      {:else}
        <span class="verdict miss" role="status">Missed</span>
      {/if}
    </div>
  </section>
{/if}

<style>
  .local {
    display: grid; gap: var(--s-2); padding: var(--s-2) var(--s-3);
    border: 2px solid var(--line); border-radius: var(--r-md); background: var(--surface);
  }
  .local.win { border-color: var(--accent); }
  .bar { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); flex-wrap: wrap; }
  .who { color: var(--text-dim); font-size: 0.95rem; overflow-wrap: anywhere; }
  .who b { color: var(--accent); font-family: var(--font-display); }
  .note { color: var(--text-dim); font-size: 0.9rem; }
  .badge {
    padding: var(--s-1) var(--s-3); border-radius: var(--r-pill);
    background: var(--bg-sunk); color: var(--accent); font: 800 0.95rem / 1.2 var(--font-display);
  }
  .verdict { font: 800 1.05rem / 1.2 var(--font-display); }
  .verdict.good { color: var(--accent); }
  .verdict.miss { color: var(--text-dim); }
  .pad { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--s-2); }
  .pick {
    --c: var(--c-answer-1);
    display: flex; align-items: center; gap: var(--s-2); min-width: 0; min-height: var(--tap-sm);
    padding: var(--s-1) var(--s-3); border: 2px solid transparent; border-radius: var(--r-md);
    background: var(--c); color: var(--ink, var(--on-accent)); font-weight: 800; font-size: 0.95rem;
    text-align: left; cursor: pointer;
  }
  .a2 { --c: var(--c-answer-2); }
  .a3 { --c: var(--c-answer-3); --ink: var(--c-answer-3-ink, var(--on-accent)); }
  .a4 { --c: var(--c-answer-4); }
  .pick:focus-visible { outline: 3px solid var(--text); outline-offset: 2px; }
  .pick:disabled { opacity: 0.6; cursor: default; }
  .letter {
    flex: none; display: grid; place-items: center; width: 1.7em; height: 1.7em;
    border-radius: var(--r-pill); background: color-mix(in srgb, currentColor 18%, transparent);
    font: 800 0.95rem / 1 var(--font-display);
  }
  .label { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  @media (max-width: 640px) { .pad { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-height: 620px) {
    .local { gap: var(--s-1); padding: var(--s-1) var(--s-2); }
    .who, .note, .badge, .pick { font-size: 0.9rem; }
  }
</style>
