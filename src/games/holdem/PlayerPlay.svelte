<script lang="ts">
  import Face from '../../components/Face.svelte';
  import { untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import { haptic } from '../../lib/haptics';
  import { sfx } from '../../lib/sound';
  import BoardView from './BoardView.svelte';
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
    untrack(() => { haptic.correct(); sfx.go(); });
  });

  function send(msg: BetMsg) {
    if (!myTurn || sent || v.paused) return;
    sfx.tap();
    sentAt = v.at;
    onbet(msg);
  }
</script>

<main class="play" inert={v.paused}>
  <div class="me">
    <p>
      {#if me}<b><Face name={me.name} />{me.name}</b>{#if v.hostPid === pid}<span class="badge">Host</span>{/if}<span>·</span><span>{me.chips} chips</span>{/if}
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
    <BoardView {v} size="md" />

    <ul class="seats" aria-label="Players">
      {#each v.players as p (p.pid)}
        <li class:acting={v.turn === p.pid} class:folded={p.folded || p.out} class:you={p.pid === pid}>
          <span class="sn">{#if p.dealer}<em class="d">D</em>{/if}<Face name={p.name} />{p.name}</span>
          <span class="sc">{p.chips}{#if p.bet} · bet {p.bet}{/if}{#if p.allin} · ALL-IN{:else if p.folded} · Folded{/if}</span>
        </li>
      {/each}
    </ul>

    {#if v.hole}
      <section class="hole-box">
        <div class="hole-head">
          <span>Your cards{#if v.handLabel} · <b>{v.handLabel}</b>{/if}</span>
          <button type="button" class="peek" onclick={() => (hideHole = !hideHole)}>{hideHole ? 'Show' : 'Hide'}</button>
        </div>
        {#if !hideHole}
          <div class="hole">
            <PlayingCard card={v.hole[0]} size="lg" />
            <PlayingCard card={v.hole[1]} size="lg" />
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
          <Button variant="danger" disabled={sent} onclick={() => send({ t: 'fold', at: v.at })}>Fold</Button>
          {#if toCall === 0}
            <Button size="lg" disabled={sent} onclick={() => send({ t: 'check', at: v.at })}>Check</Button>
          {:else}
            <Button size="lg" disabled={sent} onclick={() => send({ t: 'call', at: v.at })}>Call {callAmt}</Button>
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
    {:else if v.turn}
      <p class="muted center">{nameOf(v.turn)} is acting…</p>
    {/if}
  {/if}
</main>

<style>
  .play { width: min(100%, 640px); margin: 0 auto; display: grid; gap: var(--s-3); padding-bottom: var(--s-3); }
  .me { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); color: var(--text-dim); }
  .me p { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 0; }
  .me b { color: var(--accent); font-family: var(--font-display); }
  .badge { font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem); font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; padding: 2px 6px; border-radius: var(--r-pill); background: color-mix(in srgb, var(--accent) 22%, var(--surface)); color: var(--accent); }
  .seats { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; }
  .seats li { display: flex; flex-direction: column; padding: 6px 10px; border-radius: var(--r-sm); background: var(--surface); border: 1.5px solid var(--line); font-size: 0.86rem; }
  .seats li.acting { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, var(--surface)); }
  .seats li.folded { opacity: 0.5; }
  .sn { font-weight: 700; display: flex; align-items: center; gap: 5px; }
  .sc { color: var(--text-dim); font-variant-numeric: tabular-nums; }
  .d { display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--accent); color: var(--on-accent); font-style: normal; font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem); font-weight: 800; }
  .hole-box { display: grid; gap: var(--s-2); padding: var(--s-3); border-radius: var(--r-md); background: var(--surface); border: 1.5px solid var(--line); }
  .hole-head { display: flex; align-items: center; justify-content: space-between; font-size: 0.9rem; color: var(--text-dim); }
  .hole-head b { color: var(--accent); }
  .peek { min-height: var(--tap-min); border: 0; background: none; color: var(--accent); font-weight: 700; padding: 4px 8px; }
  .hole { display: flex; justify-content: center; gap: var(--s-3); }
  .hidden-note { text-align: center; margin: var(--s-3) 0; }
  .actions { display: grid; gap: var(--s-2); }
  .primary { display: grid; grid-template-columns: 1fr 2fr; gap: var(--s-2); }
  .raises { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; }
  .center { text-align: center; margin: 0; }
  .link { min-height: var(--tap-min); border: 0; background: none; color: var(--accent); font-weight: 700; text-decoration: underline; }
  .standings { display: grid; gap: var(--s-3); }
  .standings ol { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-2); }
  .standings li { display: flex; justify-content: space-between; padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: var(--surface); font-weight: 700; }
  .standings li.you { border: 1.5px solid var(--accent); }
  .end { display: flex; flex-direction: column; gap: var(--s-2); }
</style>
