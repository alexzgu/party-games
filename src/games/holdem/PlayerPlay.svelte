<script lang="ts">
  import Face from '../../components/Face.svelte';
  import { untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import MoveButton from '../../components/cards/MoveButton.svelte';
  import { spot } from '../../lib/cards/fly';
  import { haptic } from '../../lib/haptics';
  import Felt from '../../components/cards/Felt.svelte';
  import Rivals from '../../components/cards/Rivals.svelte';
  import BoardView from './BoardView.svelte';
  import PokerSeat from './PokerSeat.svelte';
  import type { BetMsg } from './protocol';
  import type { View } from './view';

  // Shared player play view used both on a remote Phone and on the room creator's Host device.
  let { v, pid, remaining, refusals, onbet, onnext, onagain, onclose, showHostEnd = false }: {
    v: View;
    pid: string;
    remaining: number | null;
    refusals: number;
    onbet: (msg: BetMsg) => void;
    onnext?: () => void;
    onagain?: () => void;
    onclose?: () => void;
    showHostEnd?: boolean;
  } = $props();

  let sentAt = $state<number | null>(null);
  let hideHole = $state(false);

  const me = $derived(v.players.find((p) => p.pid === pid));
  const myTurn = $derived(v.phase === 'bet' && v.turn === pid && !me?.folded && (me?.chips ?? 0) > 0);
  const sent = $derived(sentAt === v.at);
  const myBet = $derived(me?.bet ?? 0);
  const myChips = $derived(me?.chips ?? 0);
  const toCall = $derived(Math.max(0, v.currentBet - myBet));
  const callAmt = $derived(Math.min(toCall, myChips));
  const maxTo = $derived(myBet + myChips);
  const minTo = $derived(Math.min(maxTo, v.currentBet + v.minRaise));
  const canRaise = $derived(myTurn && !sent && !v.paused && !v.raiseLocked && maxTo > v.currentBet);
  const others = $derived.by(() => {
    const at = v.players.findIndex((p) => p.pid === pid);
    return [...v.players.slice(at + 1), ...v.players.slice(0, Math.max(0, at))].filter((p) => !p.out && !p.watching);
  });
  const nameOf = (id: string) => v.players.find((p) => p.pid === id)?.name ?? 'Player';

  const presets = $derived.by(() => {
    if (!canRaise) return [];
    const halfPot = Math.min(maxTo, Math.max(minTo, v.currentBet + Math.max(v.minRaise, Math.round(v.pot / 2))));
    const fullPot = Math.min(maxTo, Math.max(minTo, v.currentBet + Math.max(v.minRaise, v.pot)));
    const list: { label: string; to: number }[] = [{ label: minTo === maxTo ? `All-in (${maxTo})` : `Min (${minTo})`, to: minTo }];
    if (halfPot > minTo && halfPot < maxTo) list.push({ label: `½ Pot (${halfPot})`, to: halfPot });
    if (fullPot > halfPot && fullPot < maxTo) list.push({ label: `Pot (${fullPot})`, to: fullPot });
    if (maxTo > minTo) list.push({ label: `All-in (${maxTo})`, to: maxTo });
    return list;
  });

  $effect(() => {
    if (refusals) untrack(() => { sentAt = null; });
  });

  let turnAt = 0;
  $effect(() => {
    if (!myTurn || v.at === turnAt) return;
    turnAt = v.at;
    untrack(() => haptic.correct());
  });

  function send(msg: BetMsg) {
    if (!myTurn || sent || v.paused) return;
    sentAt = v.at;
    onbet(msg);
  }
</script>

<main class="play" inert={v.paused}>
  <div class="me">
    <p>
      {#if me}<b><Face name={me.name} />{me.name}</b><span>·</span><span>{me.chips} chips{me.bet ? ` · ${me.bet} in` : ''}</span>{#if me.dealer}<em class="d" aria-label="Dealer">D</em>{/if}{/if}
    </p>
    <Timer left={remaining} total={v.total} paused={v.paused} size={42} />
  </div>

  {#if v.phase === 'over'}
    <section class="standings">
      <h2>Final stacks</h2>
      <ol>
        {#each v.players as p, i (p.pid)}
          <li class:you={p.pid === pid}>
            <span>{i + 1}. <Face name={p.name} />{p.name}</span>
            <b>{p.chips}</b>
          </li>
        {/each}
      </ol>
      {#if showHostEnd && onagain}
        <div class="end">
          <Button size="lg" onclick={onagain}>Play again</Button>
          {#if onclose}<Button variant="ghost" onclick={onclose}>Close room</Button>{/if}
        </div>
      {/if}
    </section>
  {:else}
    <Felt game="holdem" glow={myTurn}>
      <Rivals players={others}>{#snippet seat(p)}<PokerSeat {v} {p} />{/snippet}</Rivals>
      <BoardView {v} size="md" />
      <p class="turn" role="status">{#if myTurn}<b class="pop-in">Your turn!</b>{:else if me?.folded}You folded.{:else if v.turn}{nameOf(v.turn)} is thinking…{/if}</p>
    </Felt>

    {#if v.hole}
      <section class="hole-box" use:spot={`seat:${pid}`}>
        <div class="hole-head">
          <span>Your cards{#if v.handLabel} · <b>{v.handLabel}</b>{/if}</span>
          <button type="button" class="peek" onclick={() => (hideHole = !hideHole)}>{hideHole ? 'Show' : 'Hide'}</button>
        </div>
        {#if !hideHole}
          <div class="hole">
            {#each v.hole as card, i (card)}<span class="dealt" style:--i={i}><PlayingCard {card} size="lg" /></span>{/each}
          </div>
        {:else}
          <p class="faint hidden-note">Cards hidden — tap Show to peek.</p>
        {/if}
      </section>
    {/if}

    {#if v.phase === 'showdown'}
      <p class="muted center">Next hand deals in a moment.{#if onnext} <button type="button" class="link" onclick={onnext}>Deal now</button>{/if}</p>
    {:else if myTurn}
      <div class="actions">
        <div class="primary">
          <MoveButton kind="quiet" icon="hand" disabled={sent} onclick={() => send({ t: 'fold', at: v.at })}>Fold</MoveButton>
          {#if toCall === 0}
            <MoveButton icon="check" disabled={sent} onclick={() => send({ t: 'check', at: v.at })}>Check</MoveButton>
          {:else}
            <MoveButton icon="chips" sub={callAmt === myChips ? 'All your chips' : ''} disabled={sent} onclick={() => send({ t: 'call', at: v.at })}>Call {callAmt}</MoveButton>
          {/if}
        </div>
        {#if presets.length}
          <div class="raises">
            {#each presets as pr (pr.to)}
              <Button size="sm" variant="secondary" disabled={sent} onclick={() => send({ t: 'raise', at: v.at, to: pr.to })}>{pr.label}</Button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  {/if}
</main>

<style>
  .play { width: min(100%, 640px); margin: 0 auto; display: grid; gap: var(--s-3); padding-bottom: var(--s-3); }
  @media (max-height: 640px) { .play { gap: var(--s-2); } .hole { --card-w-lg: 54px !important; } .hole-head { max-height: 32px; } }
  .me { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); color: var(--text-dim); }
  .me p { display: flex; align-items: center; gap: 6px; min-width: 0; margin: 0; white-space: nowrap; }
  .me b { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--accent); font-family: var(--font-display); }
  .d { display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--accent); color: var(--on-accent); font-style: normal; font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem); font-weight: 800; }
  .hole-box { display: grid; gap: var(--s-1); }
  .hole-head { display: flex; align-items: center; justify-content: space-between; font-size: 0.9rem; color: var(--text-dim); }
  .hole-head b { color: var(--accent); }
  .peek { min-height: var(--tap-min); border: 0; background: none; color: var(--accent); font-weight: 700; padding: 4px 8px; }
  .hole { display: flex; justify-content: center; gap: var(--s-1); --card-w-lg: 84px; }
  .hole .dealt { rotate: calc((var(--i) - 0.5) * 9deg); animation: dealt 380ms var(--ease-out) backwards; animation-delay: calc(var(--i) * 120ms); }
  @keyframes dealt { from { translate: 0 -160px; rotate: -30deg; opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .hole .dealt { animation: none; } }
  .turn { margin: 0; min-height: 1.8rem; display: grid; place-items: center; text-align: center; color: var(--felt-dim); font-weight: 700; }
  .turn b { color: var(--felt-turn); font: 800 1.3rem/1.2 var(--font-display); }
  .hidden-note { text-align: center; margin: var(--s-3) 0; }
  .actions { display: grid; gap: var(--s-2); position: sticky; bottom: 0; padding: var(--s-2) 0 calc(var(--safe-bottom) + var(--s-2)); background: linear-gradient(transparent, var(--bg) var(--s-2)); }
  .primary { display: grid; grid-template-columns: 1fr 2fr; gap: var(--s-3); }
  .raises { display: flex; gap: 6px; justify-content: center; }
  .raises > :global(*) { flex: 0 1 auto; padding-inline: clamp(6px, 2.4vw, 14px); font-size: max(min(var(--text-floor), calc(0.8rem / var(--text-scale))), 0.8rem); white-space: nowrap; }
  .center { text-align: center; margin: 0; }
  .link { min-height: var(--tap-min); border: 0; background: none; color: var(--accent); font-weight: 700; text-decoration: underline; }
  .standings { display: grid; gap: var(--s-3); }
  .standings ol { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-2); }
  .standings li { display: flex; justify-content: space-between; padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: var(--surface); font-weight: 700; }
  .standings li.you { border: 1.5px solid var(--accent); }
  .end { display: flex; flex-direction: column; gap: var(--s-2); }
</style>
