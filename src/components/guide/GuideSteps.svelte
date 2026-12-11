<script lang="ts">
  import type { Snippet } from 'svelte';

  export interface VisualStep {
    /** Short bold punchline (3–7 words). */
    title: string;
    /** Optional tiny one-line caption clarifying the graphic. */
    note?: string;
    /** Animated/static inline visual for this step. */
    art: Snippet;
  }

  // Reusable 3-step visual storyboard rendered inside HowTo's "Quick look" tab.
  // Stacked vertically so players absorb all 3 steps in a single 3-second glance with zero extra taps.
  let { steps, summary }: { steps: readonly VisualStep[]; summary?: string } = $props();
</script>

<div class="guide">
  {#if summary}<p class="lead">{summary}</p>{/if}
  <ol class="steps">
    {#each steps as step, i (step.title)}
      <li class="step">
        <div class="stage" aria-hidden="true">
          <span class="num">{i + 1}</span>
          {@render step.art()}
        </div>
        <div class="copy">
          <strong class="title">{step.title}</strong>
          {#if step.note}<p class="note">{step.note}</p>{/if}
        </div>
      </li>
    {/each}
  </ol>
</div>

<style>
  .guide { display: flex; flex-direction: column; gap: var(--s-2); }
  .lead { margin: 0; color: var(--text-dim); font-size: 0.9rem; font-weight: 600; line-height: 1.35; }
  .steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s-3); }
  .step {
    display: flex; flex-direction: column; gap: var(--s-2);
    padding: var(--s-2); border-radius: var(--r-md);
    background: var(--bg-sunk); border: 1.5px solid var(--line);
  }
  .stage {
    /* Give the badge its own strip so even wide artwork can stay centered. */
    position: relative; width: 100%; min-width: 0; height: 144px;
    container-type: inline-size;
    padding: 32px 6px 4px;
    border-radius: calc(var(--r-md) - 4px); overflow: hidden;
    background: var(--surface); border: 1px solid var(--line);
    display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center;
  }
  .num {
    position: absolute; top: 8px; left: 8px; z-index: 2;
    width: 24px; height: 24px; border-radius: 50%;
    display: grid; place-items: center;
    background: var(--accent); color: var(--on-accent);
    font-family: var(--font-display); font-weight: 800; font-size: 0.82rem; line-height: 1;
  }
  .copy { display: flex; flex-direction: column; gap: 2px; padding: 0 var(--s-1) var(--s-1); }
  .title { font-family: var(--font-display); font-size: 0.98rem; font-weight: 800; color: var(--text); line-height: 1.2; }
  .note { margin: 0; font-size: 0.86rem; color: var(--text-dim); line-height: 1.3; }
</style>
