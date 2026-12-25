<script lang="ts">
  import Button from '../../components/Button.svelte';
  import TapToFinish from '../../components/room/TapToFinish.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import CardTable from '../../components/cards/CardTable.svelte';
  import SeatChip from '../../components/cards/SeatChip.svelte';
  import { seatWay } from '../../lib/cards/table';
  import DealResult from './DealResult.svelte';
  import Standings from './Standings.svelte';
  import TablePlay from './TablePlay.svelte';
  import { nameIn, said, seatStatus } from './labels';
  import type { View } from './view';

  // The table, made to read from across a room: whose turn it is, large; every player around it with
  // the backs of their cards and their points; the play to beat in the middle and the last few
  // events underneath. Nobody's hand shows. Between deals the result; then the end.
  let { v, online, onnext, onagain, onclose, isController = true }: {
    v: View; online?: ReadonlySet<string>; onnext?: () => void; onagain?: () => void; onclose?: () => void; isController?: boolean;
  } = $props();
  const name = $derived(nameIn(v));
  const way = (pid: string) => seatWay(v.players.findIndex((p) => p.pid === pid), v.players.length);
  const recent = $derived(v.log.filter((e) => e.k !== 'deal').slice(-3).reverse());
</script>

<main class="stage">
  <TapToFinish>
    {#if v.phase === 'over'}
      <Standings {v} size="lg" />
      {#if isController}
        <div class="next">
          <Button size="lg" onclick={onagain} tip="Back to the lobby with the same players for a fresh game">Lobby</Button>
          <Button size="lg" variant="secondary" onclick={onclose} tip="Sends every phone back to the start, after asking">Close</Button>
        </div>
      {/if}
    {:else}
      <div class="head">
        {#key v.at}
          <div class="now pop-in" role="status">
            {#if v.phase === 'result'}
              <h2>Deal {v.deal} of {v.deals} done</h2>
              <p class="note">Deal {v.deal + 1} comes next.</p>
            {:else if v.turn}
              <h2><span class="who">{name(v.turn)}</span>’s turn</h2>
              <p class="note">Deal {v.deal} of {v.deals} · {v.table ? 'Beat the table, or pass.' : 'A new trick: any play.'}</p>
            {/if}
          </div>
        {/key}
        {#if v.paused}<b class="paused">Paused</b>{/if}
        <Timer left={v.left} total={v.total} paused={v.paused} size={64} />
      </div>
      {#if v.phase === 'result'}
        <DealResult {v} {name} size="lg" />
        {#if isController}<div class="next"><Button size="lg" onclick={onnext}>Next deal</Button></div>{/if}
      {:else}
        <CardTable game="big2" players={v.players}>
          {#snippet seat(p, i)}
            <SeatChip size="lg" name={p.name} color={i} cards={p.out || p.watching ? undefined : p.cards} turn={v.turn === p.pid} dim={!!(p.passed || p.out || p.watching)}
              away={!!online && !online.has(p.pid)} note={[seatStatus(v, p.pid, online), `${p.points} ${p.points === 1 ? 'pt' : 'pts'}`].filter(Boolean).join(' · ')} />
          {/snippet}
          {#snippet middle()}<TablePlay {v} {name} {way} size="lg" />{/snippet}
        </CardTable>
        {#if recent.length}<ol class="log" aria-label="Last plays">{#each recent as e (e.n)}<li>{said(e, name)}</li>{/each}</ol>{/if}
      {/if}
    {/if}
  </TapToFinish>
</main>

<style>
  .stage { flex: 1; display: grid; align-content: start; gap: var(--s-3); width: min(100%, 1400px); margin-inline: auto; padding-bottom: var(--s-3); }
  .head { display: flex; align-items: center; gap: var(--s-3); min-height: 4.5rem; }
  .now { flex: 1; min-width: 0; display: grid; gap: var(--s-1); }
  h2 { font-size: clamp(1.3rem, calc(2.6vw * var(--text-scale)), 2.4rem); line-height: 1.15; overflow-wrap: anywhere; }
  .who { color: var(--accent); }
  .note { color: var(--text-dim); font-size: clamp(1rem, calc(1.4vw * var(--text-scale)), 1.2rem); }
  .paused { color: var(--c-pass); font: 800 clamp(1rem, calc(2vw * var(--text-scale)), 1.6rem) / 1 var(--font-display); }
  .log { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; justify-content: center; gap: var(--s-1) var(--s-4); color: var(--text-dim); font-size: 0.95rem; }
  .log li:first-child { color: var(--text); font-weight: 700; }
  .next { display: grid; width: min(100%, 420px); margin-inline: auto; gap: var(--s-2); }
</style>
