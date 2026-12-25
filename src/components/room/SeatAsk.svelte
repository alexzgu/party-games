<script lang="ts">
  import Button from '../Button.svelte';
  import { crown, stepDown } from '../../lib/room/passing.svelte';
  import type { HostLink } from '../../lib/room/host-link.svelte';

  // Host screen: the seat opened with New phone. While it is open, a minute at most; then the one
  // Yes or No when a phone asks for it, beside the picture that phone should show; while that phone
  // is away after a drop, before or after the Yes, that it may come back (Close ends that); or, once
  // it closed without anyone getting it, why. The game goes on meanwhile.
  let { link }: { link: HostLink } = $props();
  const r = $derived(link.recovery);
  // The room went on on another device (this one was away, or passed it on): this one joins it there.
  $effect(() => { if (link.passed) void stepDown(link); });
</script>

{#if crown.on}
  <div class="ask pop-in" role="status">
    <p>👑 You’re the host now</p>
    <p class="small">The room moved here, and everyone comes with it. The host’s buttons are yours: keep this screen open.</p>
    <div class="answers"><Button size="sm" onclick={() => (crown.on = false)}>Got it</Button></div>
  </div>
{:else if r}
  {#key `${r.pid}:${r.sign?.word}:${r.note}:${r.away}`}
    <div class="ask pop-in" role={r.sign && !r.away ? 'alertdialog' : 'status'} aria-label="New phone for {r.name}">
      {#if r.note}
        <p>{r.note}</p>
        <div class="answers"><Button size="sm" variant="secondary" onclick={() => link.stopRecovery()}>OK</Button></div>
      {:else if r.away && r.sign}
        <p>The phone asking for {r.name}’s seat lost its connection. Waiting for it to come back.</p>
        <p class="small">It has a minute and a half. You’ll be asked about it again, with {r.sign.emoji} {r.sign.word}.</p>
        <div class="answers"><Button size="sm" variant="secondary" onclick={() => link.stopRecovery()} tip="Shuts the seat again">Close</Button></div>
      {:else if r.away}
        <p>Waiting for {r.name}’s new phone to come back.</p>
        <p class="small">It lost its connection after your Yes. It has a minute and a half.</p>
        <div class="answers"><Button size="sm" variant="secondary" onclick={() => link.stopRecovery()} tip="Takes back your Yes">Close</Button></div>
      {:else if r.sign}
        <p>A phone asks for {r.name}’s seat. Does {r.name}’s phone show this?</p>
        <div class="sign"><span class="emoji" role="img" aria-label={r.sign.word}>{r.sign.emoji}</span> <span aria-hidden="true">{r.sign.word}</span></div>
        <p class="small">If it shows something else, or you can’t see it, tap No.</p>
        <div class="answers">
          <Button size="sm" onclick={() => link.answer(true)} tip="Only if {r.name}’s phone shows this picture">Yes</Button>
          <Button size="sm" variant="secondary" onclick={() => link.answer(false)}>No</Button>
        </div>
      {:else}
        <p>{r.name}’s seat is open to a new phone for a minute. Ask them to join now.</p>
        <p class="small">The next phone to join is the one you’ll be asked about.</p>
        <div class="answers"><Button size="sm" variant="secondary" onclick={() => link.stopRecovery()} tip="Shuts the seat again">Close</Button></div>
      {/if}
    </div>
  {/key}
{/if}

<style>
  .ask {
    position: fixed; z-index: var(--z-raised); left: calc((100% + var(--safe-left) - var(--safe-right)) / 2); translate: -50% 0;
    bottom: max(var(--s-4), env(safe-area-inset-bottom)); width: min(440px, calc(100% - var(--safe-left) - var(--safe-right) - 2 * var(--s-4)));
    max-height: calc(100dvh - var(--safe-top) - var(--safe-bottom) - 2 * var(--s-4)); overflow-y: auto;
    display: flex; flex-direction: column; gap: var(--s-3); padding: var(--s-4);
    background: var(--bg-raised); border: 2px solid var(--accent); border-radius: var(--r-lg); box-shadow: var(--shadow);
  }
  p { margin: 0; font-weight: 700; overflow-wrap: anywhere; }
  .small { font-weight: 400; }
  .sign { display: flex; align-items: center; gap: var(--s-3); font-family: var(--font-display); font-weight: 800; font-size: 1.6rem; }
  .emoji { font-size: 3rem; line-height: 1; }
  .answers { display: flex; gap: var(--s-3); }
</style>
