<script lang="ts">
  import Button from '../../components/Button.svelte';
  import TapToFinish from '../../components/room/TapToFinish.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import VoteSeats from '../../components/room/VoteSeats.svelte';
  import Bars from './Bars.svelte';
  import LocalPlay from './LocalPlay.svelte';
  import Prompt from './Prompt.svelte';
  import Standings from './Standings.svelte';
  import { headline, nameIn } from './labels';
  import type { View } from './view';

  // The shared screen during play, made to read from across a room: the prompt, who has voted
  // (never for whom), then the votes each player got (never who gave them), and the end.
  let { v, localView = null, localPid = null, online, onvote, onnext, onagain, onclose }: {
    v: View; localView?: View | null; localPid?: string | null; online?: ReadonlySet<string>;
    onvote?: (targetPid: string) => void; onnext: () => void; onagain: () => void; onclose: () => void;
  } = $props();
  const name = $derived(nameIn(v));
  const voted = $derived(v.voted?.length ?? 0);
  const points = $derived(v.tally?.top.length ? v.tally.counts.filter((c) => v.tally!.top.includes(c.pid)).reduce((n, c) => n + c.votes, 0) : 0);
</script>

{#snippet head(title: string, note: string, big = false)}
  <div class="head">
    <div><h2 class:big>{title}</h2>{#if note}<p class="note">{note}</p>{/if}</div>
    {#if v.paused}<b class="paused">Paused</b>{/if}
    <Timer left={v.left} total={v.total} paused={v.paused} size={64} />
  </div>
{/snippet}

<main class="stage">
  <TapToFinish>
    {#if v.phase === 'vote' && v.prompt}
      {@render head('Who’s most likely to…', `Prompt ${v.n} of ${v.count} · ${voted} of ${v.players.length} voted · ${localPid ? 'pick on your phone or below' : 'pick on your phone'}`)}
      {#key v.at}<div class="pop-in"><Prompt prompt={v.prompt} size="lg" /></div>{/key}
      {#if localPid && localView && onvote}<LocalPlay v={localView} pid={localPid} {onvote} />{/if}
      <VoteSeats players={v.players} voted={v.voted ?? []} {online} />
    {:else if v.phase === 'reveal' && v.prompt && v.tally}
      {@render head(headline(v), `Who’s most likely to ${v.prompt}?${points ? ` · ${points === 1 ? '+1 point to the one who voted that way' : `+1 point each to the ${points} who voted that way`}` : ''}`, true)}
      <div class="pop-in"><Bars tally={v.tally} {name} size="lg" /></div>
      <div class="next"><Button size="lg" onclick={onnext}>{v.last ? 'Results' : 'Next'}</Button></div>
    {:else if v.phase === 'over'}
      <Standings {v} you={localPid ?? undefined} size="lg" />
      <div class="next">
        <Button size="lg" onclick={onagain} tip="Back to the lobby with the same players, scores at zero; the next game carries on with new prompts">Lobby</Button>
        <Button size="lg" variant="secondary" onclick={onclose} tip="Sends every phone back to the start, after asking">Close</Button>
      </div>
    {/if}
  </TapToFinish>
</main>

<style>
  .stage { flex: 1; display: grid; align-content: start; gap: var(--s-4); width: min(100%, 1400px); margin-inline: auto; padding-bottom: var(--s-4); }
  .head { display: flex; align-items: center; gap: var(--s-3); }
  .head > div { flex: 1; min-width: 0; }
  h2 { font-size: clamp(1.4rem, calc(3.4vw * var(--text-scale)), 3rem); line-height: 1.1; overflow-wrap: anywhere; }
  h2.big { color: var(--accent); font-size: clamp(1.8rem, calc(4.4vw * var(--text-scale)), 3.8rem); }
  .note { color: var(--text-dim); font-size: clamp(1rem, calc(1.6vw * var(--text-scale)), 1.4rem); overflow-wrap: anywhere; }
  .paused { color: var(--c-pass); font: 800 clamp(1rem, calc(2vw * var(--text-scale)), 1.6rem) / 1 var(--font-display); }
  @media (max-height: 620px) { .stage { gap: var(--s-2); } }
  .next { display: grid; gap: var(--s-3); grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); width: min(100%, 900px); margin-inline: auto; }
</style>
