<script lang="ts">
  import Face from '../../components/Face.svelte';
  import InkCard from '../../components/draw/InkCard.svelte';
  import Button from '../../components/Button.svelte';
  import Avatar from '../../components/room/Avatar.svelte';
  import DeviceIcon from '../../components/room/DeviceIcon.svelte';
  import Confetti from '../../components/room/Confetti.svelte';
  import { ordinal } from '../../lib/room/look';
  import type { Drawing } from '../../lib/ink';
  import type { Side } from './logic';
  import type { View } from './view';
  let { v, art, online, onvote, ontag, onkick }: {
    v: View; art: Record<string, Drawing>; online?: ReadonlySet<string>;
    onvote?: (side: Side) => void; ontag?: (id: string) => void;
    /** Host lobby: remove a player (asks first). */
    onkick?: (pid: string) => void;
  } = $props();
  const name = (id: string) => v.players.find((p) => p.pid === id)?.name ?? 'Artist';
  const votes = (n: number) => `${n} ${n === 1 ? 'vote' : 'votes'}`;
  /** Not drawing this phase: joined after the round was dealt. */
  const watching = (pid: string) => !!v.artists && !v.artists.includes(pid);
  /** The bout's votes drop onto the cards one after another, left and right in turn; when one card runs out the other goes on. */
  const drop = (i: number, n: number) => (v.result ? 2 * Math.min(n, v.result.votes[1 - i]) + Math.max(0, n - v.result.votes[1 - i]) + (n < v.result.votes[1 - i] ? i : 0) : 0);
  const lands = $derived(v.result ? v.result.votes[0] + v.result.votes[1] : 0);
  const tied = (r: NonNullable<View['result']>) => !!r.fighters[0] && !!r.fighters[1] && r.votes[0] === r.votes[1];
</script>

{#snippet fighter(f: NonNullable<View['cards']>[number])}
  <div class="fighter">
    {#if f}<InkCard drawing={art[f.id]} /><strong>{f.name}</strong>
    {:else}<div class="blank">Blank fighter</div>{/if}
  </div>
{/snippet}

{#if v.phase === 'lobby' || v.phase === 'draw' || v.phase === 'challenge'}
  {#if v.phase !== 'lobby'}<p>Waiting for fighters</p>{/if}
  <ul class="players">
    {#each v.players as p, i (p.pid)}
      <li class:arrives={v.phase !== 'lobby' && v.progress?.includes(p.pid)}>
        <Avatar name={p.name} color={i} size={36} dim={online ? !online.has(p.pid) : false} />
        <strong>{p.name}<DeviceIcon pid={p.pid} /></strong>
        {#if watching(p.pid)}<span>{v.round < 2 ? 'Draws next round' : 'Votes this round'}</span>
        {:else if v.progress?.includes(p.pid)}<span>✓ Ready</span>
        {:else if online && !online.has(p.pid)}<span>Away</span>{/if}
        {#if onkick}<button class="remove" aria-label="Remove {p.name}" onclick={() => onkick?.(p.pid)}>✕</button>{/if}
      </li>
    {/each}
  </ul>
{:else if v.phase === 'title'}
  <div class="bill"><span>{v.rematch ? 'Rematch' : 'Next fight'}</span><b>{v.title}</b><span>Who does it best?</span></div>
{:else if v.phase === 'vote' || v.phase === 'payout' || v.phase === 'tag'}
  {#key v.phase === 'vote' ? v.at : 0}
  <div class="faceoff" class:enters={v.phase === 'vote'} class:counts={!!v.result} style:--lands={lands}>
    {#each v.cards ?? [] as f, i (i)}
      <div class="side" class:won={v.result?.winner === i} class:lost={v.result && v.result.winner !== null && v.result.winner !== i}>
        {#if v.side === i}<span class="yours">Yours</span>{/if}
        {@render fighter(f)}
        {#if v.vote && onvote}
          <Button disabled={v.paused} onclick={() => onvote?.(i as Side)} label={`Vote for ${f?.name}`}>Vote</Button>
        {:else if v.result}
          <div class="ballots" aria-hidden="true">{#each Array(v.result.votes[i]) as _, n (n)}<i style:--n={drop(i, n)}>✓</i>{/each}</div>
          {#if v.result.winner === i}<b class="winner stamp">Winner!</b>{/if}
          <p>{name(v.result.artists[i])} · {votes(v.result.votes[i])} · +{v.result.points[i].toLocaleString()} pts</p>
        {:else if v.phase === 'tag' && v.progress?.length}
          <p>{v.picks?.[i] ? (v.picks[i]?.id === f?.id ? 'Keeping ' : 'Tagging in ') + v.picks[i]?.name : 'Choosing a fighter'}</p>
        {/if}
      </div>
    {/each}
    <b class="vs" aria-hidden="true">VS</b>
  </div>
  {/key}
  {#if v.phase === 'vote'}
    <p class="voters">{v.progress?.length ?? 0} voted{#each v.progress ?? [] as pid (pid)}<span class="arrives"><Face name={name(pid)} />{name(pid)}</span>{/each}</p>
  {/if}
  {#if v.phase === 'vote'}<p class="note">A tied vote goes to the challenger (right), who earns an extra tenth.</p>{/if}
  {#if v.result && tied(v.result)}<p class="note">Tied vote: the challenger’s extra tenth breaks the tie.</p>{/if}
  {#if v.phase === 'tag'}
    {#if v.options && ontag}
      <p class="note">Keep your fighter{v.side !== undefined && v.cards?.[v.side] ? ` (${v.cards[v.side]?.name})` : ''}: if it wins, +500 bonus. Or tag in another of your fighters the room has seen.</p>
      <Button disabled={v.paused} onclick={() => ontag?.('')} tip="Your fighter stays in; 500 extra points if it wins">Keep fighter</Button>
      {#if v.options.length}<h3>Or tag in a fighter</h3>{/if}
      <div class="gallery">
        {#each v.options as f (f.id)}
          <button class="tag" disabled={v.paused} onclick={() => ontag?.(f.id)} aria-label="Tag in {f.name}">
            {@render fighter(f)}
          </button>
        {/each}
      </div>
    {:else}<p>{v.progress?.length ?? 0} of 2 artists ready</p>{/if}
  {/if}
{:else if v.phase === 'scores' || v.phase === 'over'}
  {#if v.phase === 'over'}
    <Confetti colors={['var(--accent)', 'var(--c-good)', 'var(--c-pass)']} />
    <h3 class="winner">{v.players.filter((p) => p.score === v.players[0]?.score).map((p) => p.name).join(' & ')} win{v.players.filter((p) => p.score === v.players[0]?.score).length === 1 ? 's' : ''}</h3>
  {/if}
  <ol class="climb players scores">
    {#each v.players as p, i (p.pid)}
      <li style:--n={v.players.length - 1 - i}><span>{ordinal(1 + v.players.filter((x) => x.score > p.score).length)}</span><strong><Face name={p.name} />{p.name}</strong><b>{p.score.toLocaleString()}</b></li>
    {/each}
  </ol>
  {#if v.results?.some((r) => r.winner !== null)}
    <h3>Bout winners</h3>
    <div class="gallery">
      {#each v.results as r, i (i)}
        {#if r.winner !== null}
          <div>{@render fighter(r.fighters[r.winner])}<p>{r.title}</p></div>
        {/if}
      {/each}
    </div>
  {/if}
{/if}

<style>
  .bill { display: grid; gap: var(--s-2); justify-items: center; text-align: center; padding: 6vh var(--s-3); }
  .bill b { font: 800 clamp(2rem, calc(9vw * var(--text-scale)), 4.6rem)/1.05 var(--font-display); color: var(--accent); overflow-wrap: anywhere; animation: slam 0.5s var(--ease-spring) both; }
  .bill span { color: var(--text-dim); font-weight: 700; }
  .vs { position: absolute; left: 50%; top: min(24vw, 200px); translate: -50% -50%; padding: 4px 10px; rotate: -8deg; border-radius: var(--r-md); background: var(--c-pass); color: var(--card-black); font: 800 clamp(1.1rem, 5vw, 2.2rem)/1 var(--font-display); box-shadow: var(--shadow); }
  .counts .vs { display: none; }
  .enters .side:nth-child(1) { animation: from-left 0.55s var(--ease-out) both; }
  .enters .side:nth-child(2) { animation: from-right 0.55s 0.35s var(--ease-out) both; }
  .enters .vs { animation: slam 0.45s 0.75s var(--ease-spring) both; }
  .ballots { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px; min-height: 28px; }
  .ballots i { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 6px; background: var(--c-good); color: var(--card-black); font-style: normal; font-weight: 800; animation: ballot 0.32s calc(0.3s + var(--n) * 0.22s) var(--ease-out) both; }
  .stamp { justify-self: center; font: 800 1.5rem/1 var(--font-display); }
  .counts .stamp { animation: slam 0.45s calc(0.4s + var(--lands) * 0.22s) var(--ease-spring) both; }
  .counts .won .fighter { animation: cheer 0.7s calc(0.5s + var(--lands) * 0.22s) var(--ease-out) both; }
  .counts .lost .fighter { animation: bow 0.6s calc(0.5s + var(--lands) * 0.22s) var(--ease-out) both; }
  .voters { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: var(--s-1) var(--s-2); color: var(--text-dim); }
  .voters span { padding: 2px 10px; border-radius: var(--r-pill); background: var(--surface); color: var(--text); font-weight: 700; font-size: 0.9rem; }
  @keyframes slam { 0% { opacity: 0; transform: scale(2.2); } 60% { opacity: 1; } 100% { transform: none; } }
  @keyframes from-left { from { opacity: 0; transform: translateX(-60vw) rotate(-10deg); } }
  @keyframes from-right { from { opacity: 0; transform: translateX(60vw) rotate(10deg); } }
  @keyframes ballot { from { opacity: 0; transform: translateY(-70px) rotate(-30deg); } }
  @keyframes cheer { 30% { transform: translateY(-14px) rotate(-3deg); } 60% { transform: rotate(3deg); } }
  @keyframes bow { to { opacity: 0.45; transform: translateY(6px) rotate(4deg) scale(0.92); } }
  @media (prefers-reduced-motion: reduce) {
    .bill b, .enters .side, .enters .vs, .ballots i, .counts .stamp, .counts .won .fighter { animation: none; }
    .counts .lost .fighter { animation: none; opacity: 0.45; }
  }
  .faceoff { position: relative; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s-3); width: min(100%, 880px); margin-inline: auto; }
  .side, .fighter { display: grid; align-content: start; gap: var(--s-2); text-align: center; overflow-wrap: anywhere; }
  .fighter strong { font: 800 clamp(1rem, calc(3vw * var(--text-scale)), 2rem)/1.1 var(--font-display); }
  .blank { display: grid; place-items: center; aspect-ratio: 1; border: 2px dashed var(--line-strong); border-radius: var(--r-md); color: var(--text-dim); }
  .gallery { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(125px, 100%), 1fr)); gap: var(--s-3); }
  .gallery > * { max-width: 220px; }
  .gallery strong { font-size: 1rem; }
  .tag { min-height: 44px; background: var(--surface); border-radius: var(--r-md); padding: var(--s-2); }
  .players { list-style: none; padding: 0; display: grid; gap: var(--s-2); }
  li { display: flex; align-items: center; gap: var(--s-2); background: var(--surface); padding: var(--s-2) var(--s-3); border-radius: var(--r-md); }
  li strong { flex: 1; overflow-wrap: anywhere; }
  .winner { color: var(--accent); }
  .yours { justify-self: center; padding: 2px 10px; border-radius: var(--r-pill); background: var(--accent); color: var(--on-accent); font-weight: 800; font-size: 0.85rem; }
  .note { color: var(--text-dim); text-align: center; font-size: 0.95rem; }
  .remove { flex: none; min-width: 44px; min-height: 44px; border-radius: var(--r-pill); background: transparent; color: var(--text-dim); }
  li span { color: var(--text-dim); }
  @media (min-width: 800px) {
    .faceoff { width: min(100%, 110dvh); }
    .players:not(.scores) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
</style>
