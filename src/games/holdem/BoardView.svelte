<script lang="ts">
  import Face from '../../components/Face.svelte';
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import Flight from '../../components/cards/Flight.svelte';
  import { spot } from '../../lib/cards/fly';
  import { keepPlaces } from '../../lib/cards/places.svelte';
  import type { View } from './view';

  // Community board, pot, street, and showdown results shared by table/spectator and player views.
  let { v, size = 'md' }: { v: View; size?: 'sm' | 'md' | 'lg' } = $props();
  keepPlaces(() => v);
  /** What happened since this board came up: bets go to the pot, folded cards too, winnings to the winner. */
  // svelte-ignore state_referenced_locally
  const since = v.log.at(-1)?.n ?? 0;
  const moves = $derived(v.log.filter((e) => e.n > since));
  const streetLabel = $derived(
    v.street === 'preflop' ? 'Pre-flop' : v.street === 'flop' ? 'Flop' : v.street === 'turn' ? 'Turn' : 'River',
  );
  const nameOf = (pid: string) => v.players.find((p) => p.pid === pid)?.name ?? 'Player';
</script>

<section class="board {size}" aria-label="The board">
  {#snippet chip()}<i class="chip"></i>{/snippet}
  {#each moves as e (e.n)}
    {#if e.k === 'call' || e.k === 'raise'}<Flight from="seat:{e.by}" to="pot" n={e.k === 'raise' ? 4 : 2} what={chip} />
    {:else if e.k === 'fold'}<Flight from="seat:{e.by}" to="pot" n={2} />
    {:else if e.k === 'win'}{#each e.winners.filter((w) => w.amount > 0) as w (w.pid)}<Flight from="pot" to="seat:{w.pid}" n={4} what={chip} />{/each}{/if}
  {/each}
  <span class="pot-spot" use:spot={'pot'}></span>
  <p class="street">Hand {v.handNum} · {streetLabel}</p>
  {#if v.handNum}<p class="blinds">Blinds {v.blind}/{v.blind * 2}{#if v.risesIn} · {v.risesIn === 1 ? 'double next hand' : `double in ${v.risesIn} hands`}{/if}</p>{/if}
  <div class="cards" aria-label="Community cards">
    {#each v.board as card, i (card)}
      <!-- The flop turns over one after the other; a later card is alone. -->
      <span class="turned" style:--i={v.board.length === 3 ? i : 0}><PlayingCard {card} {size} /></span>
    {/each}
    {#each Array(Math.max(0, 5 - v.board.length)) as _, i (i)}
      <span class="slot {size}" aria-hidden="true"></span>
    {/each}
  </div>
  {#if v.phase !== 'showdown' || size !== 'lg'}{#key v.pot}<p class="pot"><span class="coins" aria-hidden="true"><i></i><i></i><i></i></span>Pot <b>{v.pot}</b></p>{/key}{/if}

  {#if v.phase === 'showdown' && v.showdown && size === 'lg'}
    <!-- Everyone's cards turn over at their seats (PokerSeat). -->
    <p class="winner pop-in" role="status">{#each v.showdown.rows.filter((r) => r.won > 0) as r (r.pid)}<span><b>{nameOf(r.pid)}</b> wins {r.won}</span>{/each}</p>
  {:else if v.phase === 'showdown' && v.showdown}
    <div class="showdown" role="status">
      {#each v.showdown.rows as row (row.pid)}
        <div class="srow" class:win={row.won > 0}>
          <div class="stxt">
            <b><Face name={nameOf(row.pid)} />{nameOf(row.pid)}</b>
            <span>{row.label}</span>
          </div>
          {#if row.cards}
            <div class="rev">
              <PlayingCard card={row.cards[0]} size="sm" />
              <PlayingCard card={row.cards[1]} size="sm" />
            </div>
          {/if}
          {#if row.won > 0}<span class="won">+{row.won}</span>{/if}
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .blinds { text-align: center; color: var(--text-dim); font-size: 0.9rem; }
  .chip { display: block; width: 22px; height: 22px; border-radius: 50%; border: 4px dashed var(--card-face); background: var(--card-red); box-shadow: 0 2px 5px rgb(0 0 0 / 0.5); }
  .lg .chip { width: 32px; height: 32px; border-width: 6px; }
  .pot-spot { position: absolute; left: 50%; bottom: 14px; width: 1px; height: 1px; }
  .board { position: relative; display: grid; justify-items: center; gap: var(--s-2); min-width: 0; width: 100%; color: var(--felt-text); }
  .board.lg { --card-w-lg: clamp(60px, 6.6vw, 104px); }
  .board.md { --card-w-md: clamp(46px, 14vw, 60px); }
  @media (max-height: 640px) { .board.md { --card-w-md: 40px; gap: 4px; } .md .street { display: none; } }
  .street { margin: 0; color: var(--felt-dim); font-weight: 700; font-size: 0.85rem; }
  .pot { margin: 0; display: flex; align-items: center; gap: 8px; padding: 3px 14px; border-radius: var(--r-pill); background: var(--felt-chip); font: 700 1.05rem/1.5 var(--font-display); font-variant-numeric: tabular-nums; animation: bump 320ms var(--ease-spring); }
  .lg .pot { font-size: 1.5rem; }
  .pot b { color: var(--felt-turn); }
  .coins { position: relative; width: 20px; height: 20px; }
  .coins i { position: absolute; left: 0; width: 20px; height: 9px; border-radius: 50%; border: 1.5px dashed var(--card-face); background: var(--card-red); bottom: 1px; }
  .coins i:nth-child(2) { bottom: 5px; background: var(--card-back); }
  .coins i:nth-child(3) { bottom: 9px; background: var(--felt-rim-2); }
  @keyframes bump { from { scale: 1.18; } }
  .cards { display: flex; align-items: center; justify-content: center; gap: 6px; }
  .turned { animation: turned 420ms var(--ease-out) backwards; animation-delay: calc(var(--i) * 140ms); }
  @keyframes turned { from { transform: perspective(500px) rotateY(90deg) translateY(-14px); } }
  .slot { width: var(--card-w-md); aspect-ratio: 5 / 7; border-radius: 8px; border: 2px dashed color-mix(in srgb, var(--felt-text) 28%, transparent); }
  .slot.sm { width: var(--card-w-sm); }
  .slot.lg { width: var(--card-w-lg); }
  @media (prefers-reduced-motion: reduce) { .turned, .pot { animation: none; } }
  .showdown { display: grid; gap: 6px; width: min(100%, 460px); }
  .srow { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); padding: 6px var(--s-3); border-radius: var(--r-md); border: 1.5px solid transparent; background: var(--felt-chip); }
  .srow.win { border-color: var(--felt-turn); }
  .stxt { display: flex; flex-direction: column; min-width: 0; }
  .stxt span { color: var(--felt-dim); font-size: 0.86rem; }
  .rev { display: flex; gap: 4px; flex: none; margin-left: auto; }
  .winner { margin: 0; display: grid; text-align: center; font: 700 clamp(1.1rem, calc(1.9vw * var(--text-scale)), 1.7rem)/1.25 var(--font-display); }
  .winner b { color: var(--felt-turn); }
  .won { font-family: var(--font-display); font-weight: 800; color: var(--felt-turn); font-variant-numeric: tabular-nums; flex: none; }
</style>
