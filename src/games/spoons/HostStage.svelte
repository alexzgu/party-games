<script lang="ts">
  import Face from '../../components/Face.svelte';
  import Button from '../../components/Button.svelte';
  import TapToFinish from '../../components/room/TapToFinish.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import CardTable from '../../components/cards/CardTable.svelte';
  import SeatChip from '../../components/cards/SeatChip.svelte';
  import SpoonPile from './SpoonPile.svelte';
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import { roundStatus } from './labels';
  import Standings from './Standings.svelte';
  import type { View } from './view';

  // Read-only table / spectator view for Spoons (zero private hands while passing or grabbing).
  let { v, online, onnext, onagain, onclose, isController = true }: {
    v: View; online?: ReadonlySet<string>; onnext?: () => void; onagain?: () => void; onclose?: () => void; isController?: boolean;
  } = $props();

  const nameOf = (pid: string | null) => (pid ? v.players.find((p) => p.pid === pid)?.name ?? 'Player' : '');
  const activeSeats = $derived(v.players.filter((p) => !p.out && !p.watching));
  const lockedCount = $derived(activeSeats.filter((p) => p.locked).length);
  const claimedCount = $derived(v.players.filter((p) => p.grabbed).length);
</script>

<main class="stage">
  <TapToFinish>
    {#if v.phase === 'over'}
      <Standings {v} size="lg" />
      {#if isController && onagain}
        <div class="next">
          <Button size="lg" onclick={onagain} tip="Back to the lobby with the same players for a fresh game">Play again</Button>
          {#if onclose}<Button size="lg" variant="secondary" onclick={onclose} tip="Sends every phone back to the start, after asking">Close room</Button>{/if}
        </div>
      {/if}
    {:else}
      <div class="head">
        <div class="now" role="status">
          <h2>{roundStatus(v)}</h2>
          <p class="note">
            Round {v.round} of {v.rounds}
            {#if v.phase === 'passing'} · Beat {v.beat + 1} · {lockedCount}/{activeSeats.length} locked
            {:else if v.phase === 'grab'} · {Math.max(0, v.spoons - claimedCount)} of {v.spoons} spoons left
            {:else if v.phase === 'result'} · {v.round < v.rounds ? `Round ${v.round + 1} coming up` : 'Final standings next'}{/if}
          </p>
        </div>
        {#if v.paused}<b class="paused">Paused</b>{/if}
        <Timer left={v.left} total={v.total} paused={v.paused} size={64} />
      </div>

      {#if v.phase === 'result' && v.lastRound}
        {@const res = v.lastRound}
        <section class="result-card">
          <div class="res-head">
            {#if res.opener}
              <h3><span class="who">{nameOf(res.opener)}</span> hit four of a kind!</h3>
            {:else}
              <h3>Time ran out — free-for-all grab!</h3>
            {/if}
            {#if res.revealed?.length}
              <div class="reveal-cards" aria-label="{nameOf(res.opener)}'s four of a kind">
                {#each res.revealed as card (card)}
                  <PlayingCard {card} size="lg" />
                {/each}
              </div>
            {/if}
          </div>
          <div class="res-cols">
            <div class="res-box">
              <h4>Claimed a spoon (+1)</h4>
              {#if res.grabs.length}
                <ol class="claim-list">
                  {#each res.grabs as claim (claim.pid)}
                    <li><span class="rank">#{claim.rank}</span><b><Face name={nameOf(claim.pid)} />{nameOf(claim.pid)}</b></li>
                  {/each}
                </ol>
              {:else}
                <p class="muted">Nobody grabbed a spoon.</p>
              {/if}
            </div>
            <div class="res-box miss-box">
              <h4>Missed a spoon</h4>
              {#if res.losers.length}
                <ul class="miss-list">
                  {#each res.losers as pid (pid)}
                    {@const seat = v.players.find((p) => p.pid === pid)}
                    <li><b><Face name={nameOf(pid)} />{nameOf(pid)}</b>{#if seat?.letters}<span class="letters">{seat.letters}</span>{/if}</li>
                  {/each}
                </ul>
              {:else}
                <p class="muted">Everyone grabbed one.</p>
              {/if}
            </div>
          </div>
          {#if isController && onnext}
            <div class="next"><Button size="lg" onclick={onnext}>{v.round < v.rounds ? 'Next round' : 'Final standings'}</Button></div>
          {/if}
        </section>
      {:else}
        <CardTable game="spoons" players={v.players}>
          {#snippet seat(p, i)}
            <SeatChip size="lg" pid={p.pid} name={p.name} color={i} away={p.away || (!!online && !online.has(p.pid))} dim={p.out || p.watching} turn={v.phase === 'grab' && !p.grabbed && !p.out && !p.watching}
              note={p.out ? 'Out' : p.watching ? 'Watching' : p.grabOrder !== null ? `🥄 #${p.grabOrder}` : v.phase === 'grab' ? 'Grab one!' : p.locked ? 'Ready ✓' : p.away ? 'Away' : 'Choosing…'}>
              {#snippet extra()}<span class="tally">🥄 {p.score}{#if p.letters}<em>{p.letters}</em>{/if}</span>{/snippet}
            </SeatChip>
          {/snippet}
          {#snippet middle()}
            <SpoonPile {v} size="lg" />
            <p class="ring-title">
              {#if v.phase === 'grab'}{#if v.opener}{nameOf(v.opener)} has four of a kind. Grab!{:else}Time’s up. Grab any spoon!{/if}
              {:else}{v.spoons} {v.spoons === 1 ? 'spoon' : 'spoons'}, {activeSeats.length} players{/if}
            </p>
          {/snippet}
        </CardTable>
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

  .ring-title { margin: 0; text-align: center; color: var(--felt-dim); font: 700 clamp(1rem, calc(1.6vw * var(--text-scale)), 1.4rem)/1.25 var(--font-display); }
  .tally { font: 800 1.1rem/1 var(--font-display); }
  .tally em { margin-left: 8px; font-style: normal; letter-spacing: 0.1em; color: var(--felt-turn); }

  .result-card { display: grid; gap: var(--s-3); padding: var(--s-4); border-radius: var(--r-lg); background: var(--bg-sunk); border: 2px solid var(--line); }
  .res-head { display: grid; gap: var(--s-2); justify-items: center; text-align: center; }
  .res-head h3 { margin: 0; font-size: clamp(1.2rem, calc(2.2vw * var(--text-scale)), 1.9rem); }
  .reveal-cards { display: flex; justify-content: center; gap: var(--s-2); flex-wrap: wrap; }
  .res-cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s-3); }
  .res-box { display: grid; gap: var(--s-2); align-content: start; padding: var(--s-3); border-radius: var(--r-md); background: var(--surface); }
  .res-box h4 { margin: 0; font-size: 0.95rem; color: var(--text-dim); }
  .claim-list, .miss-list { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-1); }
  .claim-list li, .miss-list li { display: flex; align-items: center; gap: var(--s-2); font-size: 1rem; }
  .rank { color: var(--accent); font-weight: 800; min-width: 2em; }
  .miss-box { border: 1.5px solid color-mix(in srgb, var(--c-bad) 35%, var(--line)); }

  .letters { font-family: var(--font-display); font-weight: 800; letter-spacing: 0.12em; color: var(--bad-ink); font-size: 0.9rem; }
  .next { display: grid; width: min(100%, 420px); margin-inline: auto; gap: var(--s-2); }
  @media (max-width: 680px) { .res-cols { grid-template-columns: 1fr; } }
</style>
