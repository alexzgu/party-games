<script lang="ts">
  import Face from '../../components/Face.svelte';
  import { sfx } from '../../lib/sound';
  import { shortNames } from './labels';
  import type { View } from './view';

  // Compact local-seat voting card embedded in the host stage during the voting phase.
  // Anti-peek: the moment the host taps a player, the picker is replaced by a neutral
  // "✓ Locked in" badge so nobody looking at the shared screen can see whom they voted for.
  let { v, pid, onvote }: { v: View; pid: string; onvote: (targetPid: string) => void } = $props();
  const me = $derived(v.players.find((p) => p.pid === pid));
  const names = $derived(shortNames(v.players));
  const locked = $derived(v.mine !== undefined);

  function pick(targetPid: string) {
    if (v.paused || locked) return;
    sfx.tap();
    onvote(targetPid);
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
      <div class="picks" role="group" aria-label="Pick a player">
        {#each v.players as p (p.pid)}
          <button class="pick" disabled={v.paused} aria-label="{p.name}{p.pid === pid ? ' (you)' : ''}"
            onclick={() => pick(p.pid)}>
            <span><Face name={p.name} />{names.get(p.pid)}</span>{#if p.pid === pid}<span class="you">you</span>{/if}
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
  .picks { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 150px), 1fr)); gap: var(--s-2); }
  .pick {
    display: flex; align-items: center; justify-content: center; gap: var(--s-1);
    min-width: 0; min-height: var(--tap-min); padding: var(--s-1) var(--s-3);
    border: 2px solid var(--line-strong); border-radius: var(--r-pill);
    background: var(--bg-sunk); color: var(--text);
    font: 800 1rem / 1.1 var(--font-display); cursor: pointer;
    transition: border-color var(--dur) ease, background var(--dur) ease;
  }
  .pick span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .you { flex: none; color: var(--text-dim); font-family: var(--font-body); font-weight: 600; font-size: 0.85rem; }
  .pick:hover:not(:disabled) { border-color: var(--accent); }
  .pick:focus-visible { outline: 3px solid var(--text); outline-offset: 2px; }
  .pick:disabled { opacity: 0.55; cursor: default; }
</style>
