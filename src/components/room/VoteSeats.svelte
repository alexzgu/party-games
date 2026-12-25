<script lang="ts">
  import Avatar from './Avatar.svelte';
  import DeviceIcon from './DeviceIcon.svelte';

  // A vote game's players (Would You Rather, Most Likely To) with where each stands: while voting
  // (`voted` given), "✓ Voted" or "Choosing", a name dimmed until that player has voted (never
  // which way); "Away" when the phone dropped. The lobby adds ✕ to remove.
  let { players, voted, online, onkick, scores = false }: {
    players: readonly { pid: string; name: string; score?: number }[]; voted?: readonly string[];
    online?: ReadonlySet<string>; onkick?: (pid: string) => void; scores?: boolean;
  } = $props();

  function status(pid: string): string {
    if (voted?.includes(pid)) return 'Voted';
    if (online && !online.has(pid)) return 'Away';
    return voted ? 'Choosing' : '';
  }
</script>

<ul class="seats">
  {#each players as p, i (p.pid)}
    {@const s = status(p.pid)}
    <li class:arrives={s === 'Voted'} class:done={s === 'Voted'} class:waiting={!!voted && s !== 'Voted'}>
      <Avatar name={p.name} color={i} size={36} dim={online ? !online.has(p.pid) : false} />
      <div class="who"><strong>{p.name}<DeviceIcon pid={p.pid} /></strong>{#if s}<span>{s === 'Voted' ? '✓ ' : ''}{s}</span>{/if}</div>
      {#if scores}<b>{p.score ?? 0}</b>{/if}
      {#if onkick}<button class="remove" aria-label="Remove {p.name}" onclick={() => onkick?.(p.pid)}>✕</button>{/if}
    </li>
  {/each}
</ul>

<style>
  .seats { list-style: none; padding: 0; margin: 0; display: grid; gap: var(--s-2); grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr)); }
  li { display: flex; align-items: center; gap: var(--s-2); min-height: var(--tap-md); padding: var(--s-1) var(--s-3); border: 2px solid var(--line); border-radius: var(--r-md); background: var(--surface); min-width: 0; transition: opacity var(--dur) ease; }
  .who { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.2; }
  .who strong { overflow-wrap: anywhere; }
  .who span { color: var(--text-dim); font-size: 0.92rem; }
  li b { font: 800 1.15rem / 1 var(--font-display); }
  .done { border-color: var(--accent); }
  .done span { color: var(--accent); font-weight: 700; }
  .waiting { opacity: 0.5; }
  .remove { flex: none; min-width: 44px; min-height: 44px; border-radius: var(--r-pill); background: transparent; color: var(--text-dim); }
</style>
