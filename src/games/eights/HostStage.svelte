<script lang="ts">
  import Button from '../../components/Button.svelte';
  import TapToFinish from '../../components/room/TapToFinish.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import CardTable from '../../components/cards/CardTable.svelte';
  import SeatChip from '../../components/cards/SeatChip.svelte';
  import { keepPlaces } from '../../lib/cards/places.svelte';
  import DealResult from './DealResult.svelte';
  import Standings from './Standings.svelte';
  import TablePlay from './TablePlay.svelte';
  import { nameIn, said, seatStatus, suitLabel, targetLabel } from './labels';
  import type { View } from './view';

  // Big-screen / spectator table view: everyone around the felt with card counts, Last Card badges,
  // points, stock + discard + active suit in the middle, and recent events underneath.
  let { v, online, onnext, onagain, onclose, isController = true }: {
    v: View;
    online?: ReadonlySet<string>;
    onnext?: () => void;
    onagain?: () => void;
    onclose?: () => void;
    isController?: boolean;
  } = $props();

  keepPlaces(() => v);
  const name = $derived(nameIn(v));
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
              <h2>Deal {v.deal} done</h2>
              <p class="note">Deal {v.deal + 1} starts next · {targetLabel(v.target)}.</p>
            {:else if v.turn}
              <h2><span class="who">{name(v.turn)}</span>’s turn</h2>
              <p class="note">
                Deal {v.deal} · {targetLabel(v.target)}
                {#if v.pendingDraw > 0} · Stack a 2 or draw {v.pendingDraw}!
                {:else if v.suit} · Active suit: {suitLabel(v.suit)}{/if}
              </p>
            {/if}
          </div>
        {/key}
        {#if v.paused}<b class="paused">Paused</b>{/if}
        <Timer left={v.left} total={v.total} paused={v.paused} size={64} />
      </div>

      {#if v.phase === 'result'}
        <DealResult {v} {name} size="lg" />
        {#if isController}
          <div class="next">
            <Button size="lg" onclick={onnext} tip="Deals the next hand right away">Next deal</Button>
          </div>
        {/if}
      {:else}
        <CardTable game="eights" players={v.players}>
          {#snippet seat(p, i)}
            <SeatChip
              size="lg"
              pid={p.pid}
              name={p.name}
              color={i}
              cards={p.out || p.watching ? undefined : p.cards}
              turn={v.turn === p.pid}
              dim={!!(p.out || p.watching)}
              away={!!online && !online.has(p.pid)}
              note={[seatStatus(v, p.pid, online), `${p.points} ${p.points === 1 ? 'pt' : 'pts'}`].filter(Boolean).join(' · ')}
            >
              {#snippet extra()}
                {#if !p.out && !p.watching && p.cards === 1}
                  <span class="last-badge">Last card!</span>
                {/if}
              {/snippet}
            </SeatChip>
          {/snippet}
          {#snippet middle()}
            <TablePlay {v} {name} size="lg" />
          {/snippet}
        </CardTable>
        {#if recent.length}
          <ol class="log" aria-label="Last plays">
            {#each recent as e (e.n)}<li>{said(e, name)}</li>{/each}
          </ol>
        {/if}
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
  .last-badge {
    display: inline-block;
    padding: 2px 9px;
    border-radius: var(--r-pill);
    background: var(--felt-turn);
    color: var(--card-black);
    font: 800 0.82rem/1.2 var(--font-display);
    white-space: nowrap;
  }
</style>
