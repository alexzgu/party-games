<script lang="ts">
  import Button from '../Button.svelte';
  import Popup from '../Popup.svelte';
  import { BOT_PID, type HostLink } from '../../lib/room/host-link.svelte';

  // Two of the host's buttons for people coming and going. Pass host: moves the room to the next
  // player in line, for a host who has to go. New phone: lets a player back in from a phone that
  // cannot prove their seat (a new phone, cleared storage, an old page). The host picks them from the room's players after checking who
  // it is; their seat then opens to one phone for a minute (SeatAsk shows it).
  let { link, players, onpass }: { link: HostLink; players: readonly { pid: string; name: string }[]; onpass?: () => void } = $props();
  let picking = $state(false);
  let passing = $state(false);
  const next = $derived(players.find((p) => p.pid === link.heir)?.name ?? '');
  const people = $derived.by(() => {
    void link.online;
    return players.filter((p) => !p.pid.startsWith(BOT_PID) && p.pid !== link.mine?.pid && !link.removed(p.pid));
  });
</script>

{#if people.length}
  <Button size="sm" variant="secondary" onclick={() => (picking = true)} tip="Lets a player back in from another phone, once you see who it is">New phone</Button>
{/if}
{#if next}
  <Button size="sm" variant="secondary" onclick={() => (passing = true)} tip="Hands the room to {next}, for when you have to go">Pass host</Button>
{/if}
{#if passing && next}
  <Popup title="Make {next} the host?" onclose={() => (passing = false)}>
    <p>The game moves to their phone and goes on. You stay in as a player.</p>
    <div class="answers">
      <Button onclick={() => { passing = false; if (onpass) onpass(); else link.passOn(); }}>Make {next} the host</Button>
      <Button variant="secondary" onclick={() => (passing = false)}>Cancel</Button>
    </div>
  </Popup>
{/if}
{#if picking}
  <Popup title="Whose phone?" onclose={() => (picking = false)}>
    <p>Pick the player in front of you. For a minute, their seat opens to the next phone that joins.</p>
    {#each people as p (p.pid)}
      <Button variant="secondary" onclick={() => { link.recoverSeat(p.pid, p.name); picking = false; }}>{p.name}</Button>
    {/each}
  </Popup>
{/if}

<style>
  .answers { display: flex; flex-direction: column; gap: var(--s-2); margin-top: var(--s-3); }
</style>
