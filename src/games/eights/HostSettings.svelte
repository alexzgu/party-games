<script lang="ts">
  import { untrack } from 'svelte';
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import Toggle from '../../components/Toggle.svelte';
  import { TARGETS, TURN_TIMES } from './logic';
  import { loadSettings } from './store';
  import { host } from './host.svelte';

  // Room rules: target score, optional action cards (2/J/Q), and seconds per turn.
  // Saved on this device right away and into the lobby's game; a game in progress keeps its own.
  let { onback }: { onback: () => void } = $props();
  const saved = loadSettings();
  let target = $state(saved.target);
  let specials = $state(saved.specials);
  let seconds = $state(saved.seconds);
  const locked = host.game !== null && host.game.phase !== 'lobby';

  $effect(() => {
    const next = { target, specials, seconds };
    untrack(() => host.settings(next));
  });
</script>

<Screen title="Room settings" {onback}>
  {#if locked}<p class="note">A game is running: this applies to the next one.</p>{/if}
  <div class="opts">
    <section class="opt" aria-labelledby="eights-target">
      <h3 id="eights-target">Target score</h3>
      <Segmented
        label="Target score"
        bind:value={target}
        options={TARGETS.map((v) => ({ value: v as number, label: v === 0 ? '1 hand' : `${v}` }))}
      />
      <p class="hint">Win a deal to score every card left in opponents’ hands (8 = 50, A/J/Q/K = 10, 2–10 = face value). First to the target wins.</p>
    </section>

    <Toggle
      bind:checked={specials}
      label="Action cards"
      hint="2 = +2 (stackable), J = Skip, Q = Reverse (Skip in 2-player). Turn off for classic Crazy Eights."
    />

    <section class="opt" aria-labelledby="eights-time">
      <h3 id="eights-time">Seconds per turn</h3>
      <Segmented
        label="Seconds per turn"
        bind:value={seconds}
        options={TURN_TIMES.map((v) => ({ value: v as number, label: v ? `${v}` : 'No limit' }))}
      />
      <p class="hint">When time runs out, the game draws or passes for that player. With no limit, the host’s Play for them button does it.</p>
    </section>
  </div>
  {#snippet actions()}
    <Button size="lg" onclick={onback} tip="Save settings and return to the lobby">Done</Button>
  {/snippet}
</Screen>

<style>
  .opts { display: grid; gap: var(--s-2); }
  .opt { display: flex; flex-direction: column; gap: var(--s-2); background: var(--surface); border-radius: var(--r-md); padding: var(--s-3) var(--s-3) var(--s-3) var(--s-4); }
  .hint { color: var(--text-faint); font-size: 0.88rem; }
  .note { margin-bottom: var(--s-3); padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: color-mix(in srgb, var(--c-pass) 14%, var(--surface)); font-weight: 600; }
</style>
