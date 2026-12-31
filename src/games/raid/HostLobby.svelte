<script lang="ts">
  import { gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import AddBot from '../../components/room/AddBot.svelte';
  import ConnectionLink from '../../components/room/ConnectionLink.svelte';
  import LobbySeats from '../../components/room/LobbySeats.svelte';
  import Qr from '../../components/room/Qr.svelte';
  import SelfSeat from '../../components/room/SelfSeat.svelte';
  import StartButton from '../../components/room/StartButton.svelte';
  import { botLevel } from '../../lib/room/botLevel.svelte';
  import { isBot } from '../../lib/room/bots';
  import { brokerSetting } from '../../lib/room/broker';
  import { joinLink } from '../../lib/room/look';
  import { go } from '../../lib/router.svelte';
  import { bossById, ROLES } from './bosses';
  import { host } from './host.svelte';
  import { MAX_PLAYERS, MIN_PLAYERS, type Role } from './state';
  import type { HostView } from './view';

  let {
    v,
    code,
    brokerChanged,
    online,
    onkick,
    onrebroker,
  }: {
    v: HostView;
    code: string;
    brokerChanged: number;
    online: ReadonlySet<string>;
    onkick: (pid: string) => void;
    onrebroker: () => void;
  } = $props();

  const link = $derived.by(() => {
    void brokerChanged;
    return joinLink('raid', code, brokerSetting());
  });
  const me = $derived(v.players.find((p) => p.pid === host.localPid));
  const botCount = $derived(v.players.filter((p) => isBot(p.pid)).length);
  const bossLabel = $derived(
    v.settings.boss === 'random'
      ? 'Random boss'
      : `${bossById(v.settings.boss).emoji} ${bossById(v.settings.boss).name}`,
  );
  const diffLabel = $derived(v.settings.difficulty === 'heroic' ? 'Heroic' : 'Normal');
  const summary = $derived(
    `${bossLabel} · ${diffLabel}${botCount ? ` · ${botLevel.now === 'hard' ? 'Hard' : 'Easy'} bots` : ''}`,
  );
  const roleCounts = $derived(
    ROLES.map((r) => ({ ...r, count: v.players.filter((p) => p.role === r.id).length })),
  );

  function pickRole(role: Role) {
    host.setMyRole(role);
  }
</script>

<main class="lobby">
  <section class="qr" aria-label="Join on your phone">
    <h2>Join on your phone</h2>
    <div class="code-box"><Qr text={link} label="QR code to join room {code}" size={220} /></div>
    <strong aria-label="Room code {code.split('').join(' ')}">{code}</strong>
    <p class="muted">Scan the code or choose Join in {gameName('raid')}.</p>
    {#if v.spectators > 0}
      <p class="muted">👀 {v.spectators} {v.spectators === 1 ? 'spectator' : 'spectators'} watching</p>
    {/if}
  </section>

  <section class="room">
    <div class="head">
      <h2>Party · {v.players.length} / {MAX_PLAYERS}</h2>
      <div class="roles-bar" aria-label="Team roles">
        {#each roleCounts as r (r.id)}
          <span class="rc">{r.emoji} {r.count}</span>
        {/each}
      </div>
    </div>

    <SelfSeat
      name={me?.name}
      full={v.players.length >= MAX_PLAYERS}
      onplay={() => host.joinLocal()}
      onwatch={() => host.leaveLocal()}
    />

    {#if !me && v.players.length > 0}
      <p class="watch-note muted">
        Watch only — this device shows the boss arena without adding a raider to the party.
      </p>
    {/if}

    {#if me}
      <div class="my-role" role="group" aria-label="Your raid role">
        <span class="muted">Your role:</span>
        <div class="role-picks">
          {#each ROLES as r (r.id)}
            <button
              type="button"
              class="rbtn"
              class:on={me.role === r.id}
              aria-pressed={me.role === r.id}
              data-tip={r.tip}
              onclick={() => pickRole(r.id)}
            >
              <span>{r.emoji} {r.name}</span>
            </button>
          {/each}
        </div>
      </div>
    {/if}

    {#if v.players.length}
      <LobbySeats
        players={v.players}
        {online}
        onkick={(pid) => {
          if (pid !== host.localPid) onkick(pid);
        }}
      />
    {:else}
      <p class="empty muted">Waiting for raiders. Scan the code, tap Play above, or add bots to solo raid.</p>
    {/if}

    <AddBot onadd={() => host.addBot()} full={v.players.length >= MAX_PLAYERS} levels bots={botCount} />

    <div class="summary">
      <span>{summary}</span>
      <Button size="sm" variant="secondary" onclick={() => go('/raid/settings')} tip="Choose boss, difficulty and bot skill">
        Settings
      </Button>
    </div>

    <StartButton
      gate={host.startGate}
      size="lg"
      players={v.players}
      {online}
      disabled={!v.canStart}
      onstart={() => host.start()}
    >
      {v.players.length < MIN_PLAYERS
        ? 'Need at least 1 raider'
        : v.players.length === 1
          ? 'Start Solo Raid'
          : `Start Raid (${v.players.length} raiders)`}
    </StartButton>

    <ConnectionLink onchange={onrebroker} />
  </section>
</main>

<style>
  .lobby {
    flex: 1;
    display: grid;
    grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.15fr);
    align-items: center;
    gap: clamp(var(--s-4), 4vw, 4rem);
    width: min(100%, 1100px);
    margin: 0 auto;
    padding: var(--s-2) 0 var(--s-4);
  }
  section { display: grid; gap: var(--s-3); min-width: 0; }
  .qr { text-align: center; justify-items: center; }
  .qr h2, .head h2 { margin: 0; }
  .code-box { display: grid; place-items: center; max-width: 100%; padding: var(--s-2); border-radius: var(--r-lg); background: var(--bg-raised); box-shadow: var(--shadow); }
  .qr strong {
    color: var(--accent);
    font: 800 clamp(2.4rem, calc(7vw * var(--text-scale)), 4.6rem) / 1 var(--font-display);
    letter-spacing: 0.14em;
  }
  .head { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); flex-wrap: wrap; }
  .roles-bar { display: flex; gap: var(--s-2); }
  .rc {
    padding: 3px 9px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1px solid var(--line);
    font-weight: 700;
    font-size: 0.85rem;
  }
  .my-role {
    display: grid;
    gap: 6px;
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    background: var(--bg-sunk);
  }
  .role-picks { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
  .rbtn {
    min-height: 44px;
    padding: 4px 8px;
    border-radius: var(--r-sm);
    border: 1.5px solid var(--line-strong);
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 0.9rem;
    cursor: pointer;
  }
  .rbtn.on {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
  }
  .summary, .empty, .watch-note {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    padding: var(--s-3) var(--s-4);
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    color: var(--text-dim);
  }
  .watch-note {
    margin: 0;
    padding: var(--s-2) var(--s-3);
    font-size: 0.9rem;
  }
  @media (max-width: 760px), (max-aspect-ratio: 1/1) {
    .lobby { grid-template-columns: 1fr; align-items: start; }
  }
</style>
