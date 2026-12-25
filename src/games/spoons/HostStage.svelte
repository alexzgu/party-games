<script lang="ts">
  import Face from '../../components/Face.svelte';
  import Button from '../../components/Button.svelte';
  import TapToFinish from '../../components/room/TapToFinish.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import Avatar from '../../components/room/Avatar.svelte';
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
  const spoonSlots = $derived(Array.from({ length: v.spoons }, (_, i) => {
    const rank = i + 1;
    const holder = v.players.find((p) => p.grabOrder === rank) ?? null;
    return { rank, holder };
  }));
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
        <section class="ring" class:hot={v.phase === 'grab'} aria-label="Spoons on the table">
          <p class="ring-title">
            {#if v.phase === 'grab'}
              {#if v.opener}<span class="who">{nameOf(v.opener)}</span> grabbed first — race for the rest!
              {:else}Beat limit reached — grab any spoon!{/if}
            {:else}
              {v.spoons} {v.spoons === 1 ? 'spoon' : 'spoons'} in the middle
            {/if}
          </p>
          <ul class="spoons">
            {#each spoonSlots as slot (slot.rank)}
              <li class:claimed={slot.holder !== null} class:live={v.phase === 'grab' && slot.holder === null}>
                <span class="icon" aria-hidden="true">🥄</span>
                {#if slot.holder}
                  <span class="claimer">#{slot.rank} {slot.holder.name}</span>
                {:else}
                  <span class="open-lbl">{v.phase === 'grab' ? 'Open!' : `#${slot.rank}`}</span>
                {/if}
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      <ul class="seats" aria-label="Players">
        {#each v.players as p, i (p.pid)}
          <li class:locked={v.phase === 'passing' && p.locked} class:grabbed={p.grabbed} class:out={p.out || p.watching}>
            <div class="who-row">
              <Avatar name={p.name} color={i} size={28} dim={p.away || (online ? !online.has(p.pid) : false)} />
              <strong>{p.name}</strong>
              {#if p.out}
                <span class="pill dim">Out</span>
              {:else if p.watching}
                <span class="pill dim">Watching</span>
              {:else if p.grabOrder !== null}
                <span class="pill got">🥄 #{p.grabOrder}</span>
              {:else if v.phase === 'passing' && p.locked}
                <span class="pill lock">Locked ✓</span>
              {:else if p.away}
                <span class="pill dim">Away</span>
              {/if}
            </div>
            <div class="meta-row">
              <span class="pts">🥄 {p.score}</span>
              {#if p.letters}<span class="letters">{p.letters}</span>{/if}
            </div>
          </li>
        {/each}
      </ul>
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

  .ring { display: grid; gap: var(--s-3); padding: var(--s-4); border-radius: var(--r-lg); background: var(--bg-sunk); border: 2px solid var(--line); text-align: center; }
  .ring.hot { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, var(--bg-sunk)); }
  .ring-title { margin: 0; font-family: var(--font-display); font-weight: 800; font-size: clamp(1.1rem, calc(2vw * var(--text-scale)), 1.6rem); }
  .spoons { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; justify-content: center; gap: var(--s-2); }
  .spoons li { display: flex; align-items: center; gap: var(--s-2); padding: var(--s-2) var(--s-3); border-radius: var(--r-pill); background: var(--surface); border: 2px solid var(--line-strong); font-weight: 700; min-height: var(--tap-sm); }
  .spoons li.live { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 20%, var(--surface)); }
  .spoons li.claimed { border-color: var(--c-good); background: color-mix(in srgb, var(--c-good) 14%, var(--surface)); }
  .icon { font-size: 1.3rem; line-height: 1; }
  .open-lbl { color: var(--text-dim); }
  .live .open-lbl { color: var(--accent); font-weight: 800; }
  .claimer { color: var(--text); }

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

  .seats { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-2); grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); }
  .seats li { display: grid; gap: var(--s-1); align-content: start; padding: var(--s-2) var(--s-3); border: 2px solid var(--line); border-radius: var(--r-md); background: var(--surface); min-width: 0; }
  .seats li.locked { border-color: var(--accent); }
  .seats li.grabbed { border-color: var(--c-good); background: color-mix(in srgb, var(--c-good) 12%, var(--surface)); }
  .seats li.out { opacity: 0.55; }
  .who-row { display: flex; align-items: center; gap: var(--s-2); min-width: 0; }
  .who-row strong { flex: 1; min-width: 0; overflow-wrap: anywhere; line-height: 1.2; }
  .pill { flex: none; padding: 2px 8px; border-radius: var(--r-pill); font-size: 0.85rem; font-weight: 800; }
  .pill.lock { background: color-mix(in srgb, var(--accent) 20%, var(--surface)); color: var(--accent); }
  .pill.got { background: color-mix(in srgb, var(--c-good) 20%, var(--surface)); color: var(--c-good); }
  .pill.dim { background: var(--bg-sunk); color: var(--text-dim); }
  .meta-row { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); }
  .pts { color: var(--text-dim); font-weight: 700; font-variant-numeric: tabular-nums; }
  .letters { font-family: var(--font-display); font-weight: 800; letter-spacing: 0.12em; color: var(--bad-ink); font-size: 0.9rem; }
  .next { display: grid; width: min(100%, 420px); margin-inline: auto; gap: var(--s-2); }
  @media (max-width: 680px) { .res-cols { grid-template-columns: 1fr; } }
</style>
