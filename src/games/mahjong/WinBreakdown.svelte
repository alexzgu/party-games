<script lang="ts">
  import Button from '../../components/Button.svelte';
  import Face from '../../components/Face.svelte';
  import FinalStandings from '../../components/room/FinalStandings.svelte';
  import { secs } from '../../lib/room/look';
  import Tile from './Tile.svelte';
  import { WIND_HANZI, WIND_NAMES } from './tiles';
  import type { View } from './view';

  let {
    v,
    left = null,
    onnext,
    onagain,
    onclose,
  }: {
    v: View;
    left?: number | null;
    onnext?: () => void;
    onagain?: () => void;
    onclose?: () => void;
  } = $props();

  const outcome = $derived(v.lastOutcome);
  const winnerSeat = $derived(
    outcome?.winnerSeat !== undefined ? (v.seats[outcome.winnerSeat] ?? null) : null,
  );
  const fromSeat = $derived(
    outcome?.fromSeat !== undefined ? (v.seats[outcome.fromSeat] ?? null) : null,
  );
  const sortedPlayers = $derived(
    [...v.players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)),
  );
  const nextSecs = $derived(secs(left));
  const isLastHand = $derived(v.handIndex + 1 >= v.totalHands);

  const winHeading = $derived.by(() => {
    if (!outcome || outcome.kind !== 'win') return '流局 · Exhaustive Draw';
    if (outcome.robKong) return '搶槓！ Robbed the Kong!';
    if (outcome.selfDraw) return '自摸！ Self-Draw Mahjong!';
    return '食糊！ Mahjong!';
  });

  const deltaText = (n: number) => (n > 0 ? `+${n}` : `${n}`);
</script>

{#if v.phase === 'over'}
  <section class="over-wrap" aria-label="Final standings">
    <FinalStandings
      players={sortedPlayers}
      note="{v.totalHands} {v.totalHands === 1 ? 'hand' : 'hands'} played · Hong Kong Old Style"
      colors={['#1fd19a', '#ffd166', '#ff6b4a', '#38bdf8']}
      you={v.me ?? undefined}
      size="md"
    />

    {#if v.history.length > 0}
      <div class="hist-card">
        <h3>Hand recap</h3>
        <ul class="hist-list">
          {#each v.history as h (h.handIndex)}
            {@const wName = h.winnerPid ? v.players.find((p) => p.pid === h.winnerPid)?.name : null}
            <li>
              <span class="h-num">Hand {h.handIndex + 1} ({WIND_HANZI[h.roundWind]})</span>
              {#if h.kind === 'draw'}
                <span class="h-res muted">Draw game (流局)</span>
              {:else}
                <span class="h-res">
                  <b>{wName ?? 'Winner'}</b> · {h.score?.fan ?? 0} Fan
                  {h.selfDraw ? '(自摸)' : h.robKong ? '(搶槓)' : ''}
                </span>
              {/if}
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if onagain || onclose}
      <div class="over-acts">
        {#if onagain}
          <Button
            size="lg"
            onclick={onagain}
            tip="Return to the lobby with the same players to play another match"
          >
            Play again
          </Button>
        {/if}
        {#if onclose}
          <Button
            size="lg"
            variant="secondary"
            onclick={onclose}
            tip="Close this room and return everyone to the start"
          >
            Close
          </Button>
        {/if}
      </div>
    {/if}
  </section>
{:else if v.phase === 'handOver' && outcome}
  <section class="hand-over" aria-label="Hand result">
    {#if outcome.kind === 'win' && winnerSeat && outcome.score}
      <div class="banner win">
        <h2>{winHeading}</h2>
        <p class="sub">
          <b><Face name={winnerSeat.name} />{winnerSeat.name}</b>
          ({WIND_HANZI[winnerSeat.seatWind]} {WIND_NAMES[winnerSeat.seatWind]})
          {#if outcome.selfDraw}
            wins by self-draw!
          {:else if fromSeat}
            claims from <b>{fromSeat.name}</b>!
          {/if}
        </p>
      </div>

      <div class="winning-tiles" aria-label="Winning hand">
        {#if winnerSeat.melds.length > 0}
          <div class="tile-group">
            {#each winnerSeat.melds as m, mi (`wm-${mi}`)}
              <div class="meld-box">
                {#each m.tiles as t (`wm-${mi}-${t}`)}
                  <Tile tile={t} size="sm" labeled={v.settings.labels} />
                {/each}
              </div>
            {/each}
          </div>
        {/if}
        <div class="tile-group">
          {#each outcome.hands[winnerSeat.pid] ?? [] as t (t)}
            <Tile
              tile={t}
              size="sm"
              labeled={v.settings.labels}
              fresh={t === outcome.winTile}
            />
          {/each}
        </div>
      </div>

      <div class="fan-card">
        <div class="fan-head">
          <h3>Fan Breakdown</h3>
          <span class="fan-total">
            {outcome.score.fan} Fan{outcome.score.limit ? ' · Limit!' : ''} · {outcome.score.points} pts
          </span>
        </div>
        <ul class="fan-list">
          {#each outcome.score.items as item (`${item.name}-${item.fan}`)}
            <li>
              <span class="f-hanzi">{item.hanzi}</span>
              <span class="f-name">{item.name}</span>
              <b class="f-val">{item.fan >= 13 ? 'Limit' : `+${item.fan} Fan`}</b>
            </li>
          {/each}
        </ul>
      </div>
    {:else}
      <div class="banner draw">
        <h2>流局 · Exhaustive Draw</h2>
        <p class="sub">The wall ran out before anyone called Mahjong — no points change hands.</p>
      </div>

      <div class="revealed-all">
        {#each v.seats as s (s.pid)}
          <div class="rev-row">
            <span class="rev-who">
              <b>{WIND_HANZI[s.seatWind]}</b> <Face name={s.name} />{s.name}
            </span>
            <div class="rev-tiles">
              {#each outcome.hands[s.pid] ?? s.revealedHand ?? [] as t (t)}
                <Tile tile={t} size="xs" labeled={v.settings.labels} />
              {/each}
            </div>
          </div>
        {/each}
      </div>
    {/if}

    <div class="standings-card">
      <h3>Scores after Hand {v.handIndex + 1} of {v.totalHands}</h3>
      <ul class="score-list">
        {#each sortedPlayers as p (p.pid)}
          {@const d = outcome.deltas[p.pid] ?? 0}
          <li class:me={p.pid === v.me}>
            <span class="p-name"><Face name={p.name} />{p.name}</span>
            <span class="p-delta" class:pos={d > 0} class:neg={d < 0}>
              {d === 0 ? '—' : deltaText(d)}
            </span>
            <b class="p-score">{p.score}</b>
          </li>
        {/each}
      </ul>
    </div>

    <div class="next-row">
      {#if onnext}
        <Button
          size="lg"
          onclick={onnext}
          tip={isLastHand ? 'Show final match standings' : 'Deal the next hand immediately'}
        >
          {isLastHand ? 'Final Standings' : 'Next Hand'}{#if nextSecs !== null} ({nextSecs}s){/if}
        </Button>
      {:else if nextSecs !== null}
        <p class="muted next-note">
          {isLastHand ? 'Final standings' : 'Next hand'} in {nextSecs}s…
        </p>
      {/if}
    </div>
  </section>
{/if}

<style>
  .hand-over, .over-wrap {
    display: grid;
    gap: var(--s-3);
    width: min(100%, 760px);
    margin-inline: auto;
  }

  .banner {
    text-align: center;
    padding: var(--s-3) var(--s-4);
    border-radius: var(--r-lg);
    background: var(--surface);
    border: 2px solid var(--line);
  }
  .banner.win {
    background: linear-gradient(155deg, color-mix(in srgb, var(--c-mahjong) 24%, var(--surface)), color-mix(in srgb, var(--c-gold) 18%, var(--surface)));
    border-color: var(--c-gold);
  }
  .banner h2 {
    margin: 0;
    color: var(--c-gold);
    font-size: clamp(1.35rem, 4.5vw, 2rem);
  }
  .sub {
    margin: var(--s-1) 0 0;
    color: var(--text-dim);
    font-size: 0.95rem;
  }
  .sub b { color: var(--text); }

  .winning-tiles {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--s-2);
    padding: var(--s-3);
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--felt-mahjong) 75%, var(--bg-sunk));
    border: 1.5px solid var(--felt-rim-2);
  }
  .tile-group {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    align-items: center;
  }
  .meld-box {
    display: inline-flex;
    gap: 2px;
    padding: 3px 5px;
    border-radius: 8px;
    background: rgb(0 0 0 / 0.28);
  }

  .fan-card, .standings-card, .hist-card, .revealed-all {
    display: grid;
    gap: var(--s-2);
    padding: var(--s-3);
    border-radius: var(--r-md);
    background: var(--surface);
    border: 1.5px solid var(--line);
  }
  .fan-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--s-2);
    flex-wrap: wrap;
  }
  h3 {
    margin: 0;
    font-size: 0.92rem;
    color: var(--text-dim);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .fan-total {
    font-family: var(--font-display);
    font-weight: 800;
    color: var(--c-gold);
    font-size: 1rem;
  }

  .fan-list, .score-list, .hist-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  .fan-list li {
    display: flex;
    align-items: baseline;
    gap: var(--s-2);
    padding: 6px var(--s-2);
    border-radius: var(--r-sm);
    background: var(--bg-sunk);
  }
  .f-hanzi {
    font-weight: 800;
    color: var(--accent);
    min-width: 3.4em;
  }
  .f-name { flex: 1; font-weight: 600; }
  .f-val {
    font-family: var(--font-display);
    font-weight: 800;
    color: var(--c-gold);
  }

  .score-list li {
    display: flex;
    align-items: center;
    gap: var(--s-2);
    padding: 6px var(--s-3);
    border-radius: var(--r-sm);
    background: var(--bg-sunk);
  }
  .score-list li.me { outline: 2px solid var(--accent); }
  .p-name { flex: 1; font-weight: 700; min-width: 0; overflow-wrap: anywhere; }
  .p-delta { font-family: var(--font-display); font-weight: 800; font-size: 0.92rem; color: var(--text-dim); }
  .p-delta.pos { color: var(--c-good); }
  .p-delta.neg { color: var(--bad-ink); }
  .p-score { font-family: var(--font-display); font-weight: 800; font-size: 1.05rem; min-width: 3.2em; text-align: right; }

  .revealed-all { gap: var(--s-2); }
  .rev-row { display: grid; gap: 4px; }
  .rev-who { font-size: 0.88rem; font-weight: 700; }
  .rev-tiles { display: flex; flex-wrap: wrap; gap: 2px; }

  .hist-list li {
    display: flex;
    justify-content: space-between;
    gap: var(--s-2);
    flex-wrap: wrap;
    font-size: 0.88rem;
    padding: 4px var(--s-2);
    border-radius: var(--r-sm);
    background: var(--bg-sunk);
  }
  .h-num { color: var(--text-dim); font-weight: 700; }

  .next-row, .over-acts {
    display: grid;
    gap: var(--s-2);
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
  }
  .next-note {
    margin: 0;
    text-align: center;
    font-weight: 700;
  }
</style>
