<script lang="ts">
  import type { Snippet } from 'svelte';
  import Button from '../Button.svelte';
  import Popup from '../Popup.svelte';
  import { unlockAudio } from '../../lib/sound';

  import { rosterKey, type StartGate } from '../../lib/room/startGate.svelte';

  // Host lobby: Start, which asks first while any player's phone is disconnected (they are dealt
  // in like the others, so the game would wait for them). Once too few are left to start
  // (`disabled`), the question closes.
  let { gate, confirmOnly = false, players, online, disabled, size, onstart, children }: {
    gate: StartGate;
    confirmOnly?: boolean;
    /** Everyone who would be in the game. */
    players: readonly { pid: string; name: string }[];
    /** Who is connected; none given (demo screens): everyone. */
    online?: ReadonlySet<string>;
    disabled: boolean;
    size?: 'lg';
    onstart: () => void;
    children: Snippet;
  } = $props();

  const away = $derived(online ? players.filter((p) => !online.has(p.pid)) : []);
  const key = $derived(disabled ? '' : rosterKey(players, online));
  function cancel() { gate.pending = ''; }
  $effect(() => { if (gate.pending && gate.pending !== key) cancel(); });
  $effect(() => () => cancel());

  function start() {
    if (disabled) return;
    unlockAudio();
    onstart();
  }
</script>

{#if !confirmOnly}
  <Button {size} {disabled} onclick={start}>{@render children()}</Button>
{/if}

{#if key && gate.pending === key}
  <Popup title="{away.length} {away.length === 1 ? 'phone is' : 'phones are'} disconnected. Start anyway?" onclose={cancel}>
    <div class="ask">
      <p>Not connected: <b>{away.map((p) => p.name).join(', ')}</b>. They can rejoin with the same code.</p>
      <Button onclick={() => gate.confirm(key, start)}>Start anyway</Button>
      <Button variant="secondary" onclick={cancel}>Wait</Button>
    </div>
  </Popup>
{/if}

<style>
  .ask { display: flex; flex-direction: column; gap: var(--s-2); text-align: left; }
  p { margin-bottom: var(--s-2); overflow-wrap: anywhere; }
</style>
