<script lang="ts">
  import Face from '../../components/Face.svelte';
  import { sfx } from '../../lib/sound';
  import { sides } from './rules';
  import type { Side } from './logic';
  import type { View } from './view';

  // Compact local-seat voting card embedded in the host stage during the voting phase.
  // Anti-peek: the moment the host taps a side, both buttons are replaced by a neutral
  // "✓ Locked in" badge so nobody looking at the shared screen can see which choice was picked.
  let { v, pid, onvote }: { v: View; pid: string; onvote: (side: Side) => void } = $props();
  const me = $derived(v.players.find((p) => p.pid === pid));
  const texts = $derived(v.prompt ? sides(v.prompt) : ['', '']);
  const locked = $derived(v.mine !== undefined || !!v.voted?.includes(pid));
  const SIDES: Side[] = [0, 1];

  function pick(side: Side) {
    if (v.paused || locked) return;
    sfx.tap();
    onvote(side);
  }
</script>

{#if v.phase === 'vote' && v.prompt}
  <section class="local-vote" aria-label="Your vote">
    <div class="bar">
      <span class="label">Your vote{#if me} · <b><Face name={me.name} />{me.name}</b>{/if}</span>
      {#if locked}
        <span class="locked" role="status">✓ Locked in</span>
      {/if}
    </div>
    {#if !locked}
      <div class="picks" role="group" aria-label="Choose an option">
        {#each SIDES as side (side)}
          <button class="pick" class:b={side === 1} disabled={v.paused} onclick={() => pick(side)}>
            {texts[side]}
          </button>
        {/each}
      </div>
    {/if}
  </section>
{/if}

<style>
  .local-vote {
    display: grid; gap: var(--s-2); padding: var(--s-3) var(--s-4);
    border: 2px solid var(--line-strong); border-radius: var(--r-lg); background: var(--surface);
  }
  .bar { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); flex-wrap: wrap; }
  .label { color: var(--text-dim); font-size: 0.95rem; }
  .label b { color: var(--accent); font-family: var(--font-display); }
  .locked {
    display: inline-flex; align-items: center; gap: var(--s-1);
    padding: var(--s-1) var(--s-3); border-radius: var(--r-pill);
    background: var(--bg-sunk); color: var(--accent);
    font: 800 0.95rem / 1.2 var(--font-display);
  }
  .picks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s-2); }
  .pick {
    min-height: var(--tap-md); padding: var(--s-2) var(--s-3);
    border: 2px solid transparent; border-radius: var(--r-md);
    background: var(--c-choice-a); color: var(--on-accent);
    font: 800 1rem / 1.2 var(--font-display); text-align: center;
    cursor: pointer; overflow-wrap: anywhere;
    transition: opacity var(--dur) ease, transform var(--dur) var(--ease-out);
  }
  .pick.b { background: var(--c-choice-b); }
  .pick:focus-visible { outline: 3px solid var(--text); outline-offset: 2px; }
  .pick:disabled { opacity: 0.55; cursor: default; }
  @media (max-width: 600px) { .picks { grid-template-columns: 1fr; } }
</style>
