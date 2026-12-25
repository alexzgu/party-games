<script lang="ts">
  import Face from '../../components/Face.svelte';
  import Button from '../../components/Button.svelte';
  import Avatar from '../../components/room/Avatar.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import { REVEAL_STAGES } from '../../lib/pictures/types';
  import RevealCanvas from './RevealCanvas.svelte';
  import Standings from './Standings.svelte';
  import type { HostView } from './view';

  let { v, online, onsharpen, onreveal, onnext, onagain, onclose }: {
    v: HostView;
    online?: ReadonlySet<string>;
    onsharpen: () => void;
    onreveal: () => void;
    onnext: () => void;
    onagain: () => void;
    onclose: () => void;
  } = $props();

  const nameOf = $derived((pid: string) => v.players.find((p) => p.pid === pid)?.name ?? 'Player');
  const isLastRound = $derived(v.round >= v.rounds);
</script>

<main class="stage" inert={v.paused}>
  {#if v.phase === 'draw'}
    <section class="draw-stage">
      <div class="draw-head">
        <div>
          <h2>Draw your secret word!</h2>
          <p class="muted">{v.drawnPids.length} of {v.drawerPids.length} drawings submitted</p>
        </div>
        <Timer left={v.left} total={v.total} paused={v.paused} size={76} />
      </div>
      <ul class="draw-roster">
        {#each v.players.filter((p) => v.drawerPids.includes(p.pid)) as p, i (p.pid)}
          {@const done = v.drawnPids.includes(p.pid)}
          {@const away = online ? !online.has(p.pid) : false}
          <li class:arrives={done} class:done>
            <Avatar name={p.name} color={i} size={40} dim={away} />
            <strong>{p.name}</strong>
            <span class="badge">{done ? 'Ready ✓' : away ? 'Away' : 'Drawing…'}</span>
          </li>
        {/each}
      </ul>
      <div class="foot-acts">
        <Button variant="secondary" onclick={onnext}>Start revealing now</Button>
      </div>
    </section>

  {:else if v.phase === 'reveal'}
    <section class="reveal-grid">
      <div class="visual">
        <div class="meta-bar">
          <div class="stage-info">
            <span class="pill">Stage {v.stage + 1} / {v.totalStages}</span>
            {#if v.hint}<span class="pill hint">Hint: <strong>{v.hint}</strong></span>{/if}
          </div>
          <Timer left={v.left} total={v.total} paused={v.paused} size={58} />
        </div>

        <div class="progress" aria-hidden="true">
          {#each Array(v.totalStages) as _, i}
            <span class="seg" class:lit={i <= v.stage}></span>
          {/each}
        </div>

        <RevealCanvas
          picture={v.picture?.ref}
          style={v.style}
          stage={v.stage}
          seed={v.roundSeed}
          label="Round {v.round} picture"
        />

        <div class="word-shape" aria-label="Word hint">
          {#each [...v.wordShape] as ch, idx (idx)}
            <span class:space={ch === ' '}>{ch === ' ' ? '\u00A0' : ch}</span>
          {/each}
        </div>
      </div>

      <aside class="side">
        <div class="host-btns">
          <Button size="sm" variant="secondary" disabled={v.stage >= v.totalStages - 1} onclick={onsharpen}>
            {v.stage >= v.totalStages - 1 ? 'Fully clear' : 'Sharpen'}
          </Button>
          <Button size="sm" onclick={onreveal}>Show answer</Button>
        </div>

        <div class="card">
          <h3>Solved ({v.solvedPids.length})</h3>
          {#if v.solvedPids.length}
            <div class="solved-pills">
              {#each v.solvedPids as pid (pid)}
                <span class="solved-pill arrives">✓ <Face name={nameOf(pid)} />{nameOf(pid)}</span>
              {/each}
            </div>
          {:else}
            <p class="muted">No one has solved it yet.</p>
          {/if}
        </div>

        <div class="card feed-card">
          <h3>Guesses</h3>
          {#if v.feed.length}
            <ul class="feed">
              {#each [...v.feed].reverse() as entry, idx (`${entry.pid}-${entry.at}-${idx}`)}
                <li class:close={entry.close}>
                  <b><Face name={nameOf(entry.pid)} />{nameOf(entry.pid)}</b>
                  <span>{entry.text}</span>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="muted">Guesses from phones will show up here.</p>
          {/if}
        </div>
      </aside>
    </section>

  {:else if v.phase === 'roundEnd'}
    <section class="recap-grid">
      <div class="visual">
        <RevealCanvas
          picture={v.picture?.ref}
          style={v.style}
          stage={REVEAL_STAGES - 1}
          seed={v.roundSeed}
          label={v.answer ?? 'Revealed picture'}
        />
      </div>
      <aside class="recap-side">
        <div class="answer-card pop-in">
          <span class="muted">The answer was</span>
          <h2>{v.answer}</h2>
        </div>
        <div class="recap-head">
          <h3>Round points</h3>
          <Timer left={v.left} total={v.total} paused={v.paused} size={52} />
        </div>
        <ul class="score-list">
          {#each v.standings as p (p.pid)}
            {@const roundSolve = v.solved[p.pid]}
            <li class:got={!!roundSolve}>
              <strong><Face name={p.name} />{p.name}</strong>
              {#if roundSolve}<span class="pts">+{roundSolve.points}</span>{/if}
              <b>{p.score}</b>
            </li>
          {/each}
        </ul>
        <Button size="lg" onclick={onnext}>{isLastRound ? 'Final standings' : 'Next picture'}</Button>
      </aside>
    </section>

  {:else if v.phase === 'over'}
    <section class="over-stage">
      <Standings players={v.standings} rounds={v.rounds} size="lg" />
      <div class="over-acts">
        <Button size="lg" onclick={onagain}>Play again</Button>
        <Button size="lg" variant="secondary" onclick={onclose}>Close room</Button>
      </div>
    </section>
  {/if}
</main>

{#if v.paused}
  <div class="paused" role="status">
    <div>
      <h2>Paused</h2>
      <p>Waiting for the host to resume.</p>
    </div>
  </div>
{/if}

<style>
  .stage { flex: 1; display: grid; align-content: center; gap: var(--s-4); }
  .draw-stage { width: min(100%, 860px); margin-inline: auto; display: grid; gap: var(--s-4); }
  .draw-head { display: flex; justify-content: space-between; align-items: center; gap: var(--s-3); }
  .draw-head h2 { margin: 0; font-size: clamp(1.6rem, 3.6vw, 2.5rem); color: var(--accent); }
  .draw-roster { list-style: none; padding: 0; margin: 0; display: grid; gap: var(--s-2); grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
  .draw-roster li {
    display: flex; align-items: center; gap: var(--s-3); padding: var(--s-3);
    border-radius: var(--r-md); background: var(--surface); border: 2px solid var(--line);
  }
  .draw-roster li.done { border-color: var(--c-good); background: color-mix(in srgb, var(--c-good) 12%, var(--surface)); }
  .draw-roster strong { flex: 1; overflow-wrap: anywhere; }
  .badge { color: var(--text-dim); font-weight: 700; font-size: 0.9rem; }
  .draw-roster li.done .badge { color: var(--c-good); }
  .foot-acts { display: flex; justify-content: center; }

  .reveal-grid, .recap-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.55fr) minmax(260px, 1fr);
    gap: var(--s-4);
    align-items: start;
  }
  .visual { display: grid; gap: var(--s-3); min-width: 0; }
  .meta-bar { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); flex-wrap: wrap; }
  .stage-info { display: flex; flex-wrap: wrap; gap: var(--s-2); align-items: center; }
  .pill {
    padding: var(--s-1) var(--s-3); border-radius: var(--r-pill);
    background: var(--surface); border: 1px solid var(--line); font-weight: 700;
  }
  .pill.hint { border-color: var(--accent); color: var(--accent); }
  .progress { display: grid; grid-template-columns: repeat(5, 1fr); gap: var(--s-2); }
  .seg { height: 7px; border-radius: var(--r-pill); background: var(--overlay-strong); }
  .seg.lit { background: var(--accent); }

  .word-shape {
    display: flex; flex-wrap: wrap; justify-content: center; gap: var(--s-1);
    padding: var(--s-3); border-radius: var(--r-md); background: var(--surface);
    font: 800 clamp(1.3rem, 3vw, 2rem) / 1 var(--font-display); letter-spacing: 0.08em;
  }
  .word-shape span { min-width: 0.9ch; text-align: center; }
  .word-shape span.space { min-width: 1.4ch; }

  .side, .recap-side { display: grid; gap: var(--s-3); min-width: 0; }
  .host-btns { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s-2); }
  .card {
    display: grid; gap: var(--s-2); padding: var(--s-3);
    border-radius: var(--r-md); background: var(--surface); border: 1px solid var(--line);
  }
  .card h3 { margin: 0; font-size: 0.95rem; color: var(--text-dim); }
  .solved-pills { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .solved-pill {
    padding: var(--s-1) var(--s-3); border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-good) 20%, var(--surface));
    border: 1px solid var(--c-good); color: var(--c-good); font-weight: 700;
  }
  .feed-card { max-height: 360px; overflow: hidden; }
  .feed { list-style: none; padding: 0; margin: 0; display: grid; gap: var(--s-2); overflow-y: auto; max-height: 290px; }
  .feed li {
    display: flex; gap: var(--s-2); align-items: baseline; padding: var(--s-2) var(--s-3);
    border-radius: var(--r-sm); background: var(--bg-sunk);
  }
  .feed li.close { background: color-mix(in srgb, var(--c-gold) 18%, var(--bg-sunk)); color: var(--c-gold); font-weight: 700; }
  .feed b { color: var(--accent); flex: none; }
  .feed span { overflow-wrap: anywhere; }

  .answer-card {
    padding: var(--s-4); border-radius: var(--r-lg); text-align: center;
    background: color-mix(in srgb, var(--accent) 16%, var(--surface));
    border: 2px solid var(--accent);
  }
  .answer-card h2 { margin: var(--s-1) 0 0; font-size: clamp(1.6rem, 3.6vw, 2.6rem); color: var(--accent); overflow-wrap: anywhere; }
  .recap-head { display: flex; justify-content: space-between; align-items: center; }
  .recap-head h3 { margin: 0; }
  .score-list { list-style: none; padding: 0; margin: 0; display: grid; gap: var(--s-2); }
  .score-list li {
    display: flex; align-items: center; gap: var(--s-2); padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md); background: var(--surface);
  }
  .score-list li.got { border: 1px solid var(--c-good); }
  .score-list strong { flex: 1; overflow-wrap: anywhere; }
  .pts { color: var(--c-good); font-weight: 800; }
  .score-list b { font: 800 1.2rem / 1 var(--font-display); }

  .over-stage { display: grid; gap: var(--s-4); justify-items: center; }
  .over-acts { display: flex; flex-wrap: wrap; gap: var(--s-3); justify-content: center; }

  .paused {
    padding: max(var(--s-4), var(--safe-top)) max(var(--s-4), var(--safe-right)) max(var(--s-4), var(--safe-bottom)) max(var(--s-4), var(--safe-left));
    position: fixed; inset: 0; z-index: var(--z-overlay); display: grid; place-items: center;
    background: color-mix(in srgb, var(--bg) 85%, transparent);
  }
  .paused > div { display: grid; gap: var(--s-2); text-align: center; padding: var(--s-5); background: var(--surface); border-radius: var(--r-lg); }

  @media (max-width: 820px) {
    .reveal-grid, .recap-grid { grid-template-columns: 1fr; }
  }
</style>
