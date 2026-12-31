<script lang="ts">
  import { GAMES, type GameId } from '../../app.config';
  import { FULL_ROOM_GAMES } from '../../lib/registry';
  import { go } from '../../lib/router.svelte';
  import type { HostLink } from '../../lib/room/host-link.svelte';
  import Button from '../Button.svelte';
  import Popup from '../Popup.svelte';

  // Moves the entire room — host, players, and spectators — to another full room game under the
  // same 4-letter code so nobody has to rescan a QR code or retype a room code.
  let {
    game,
    link,
    onclose,
  }: {
    game: GameId;
    link: HostLink;
    /** Closes the current game's host session after `link.switchGame` broadcasts to phones. */
    onclose: () => void;
  } = $props();

  let picking = $state(false);
  const fullRoomSet = new Set<GameId>(FULL_ROOM_GAMES);
  const choices = $derived(
    GAMES.filter((g) => fullRoomSet.has(g.id) && g.id !== game).sort((a, b) => a.name.localeCompare(b.name)),
  );

  function pick(nextGame: GameId) {
    picking = false;
    const dest = link.switchGame(nextGame);
    onclose();
    go(dest.replace(/^#/, ''));
  }
</script>

<Button
  size="sm"
  variant="ghost"
  onclick={() => (picking = true)}
  tip="Switch everyone in this room to another game without rescanning"
>
  🔀 Switch game
</Button>

{#if picking}
  <Popup title="Switch game" onclose={() => (picking = false)}>
    <p class="intro">
      Pick the next game. This closes the current game and moves every connected phone into room <b>{link.at}</b> automatically.
    </p>
    <div class="choices">
      {#each choices as g (g.id)}
        <button type="button" onclick={() => pick(g.id)} data-tip="Move everyone in this room to {g.name}">
          <span class="emoji" aria-hidden="true">{g.emoji}</span>
          <span class="meta">
            <b>{g.name}</b>
            <small>{g.players} players</small>
          </span>
        </button>
      {/each}
    </div>
  </Popup>
{/if}

<style>
  .intro { color: var(--text-dim); margin: 0 0 var(--s-3); line-height: 1.4; }
  .intro b { color: var(--text); letter-spacing: 0.08em; }
  .choices {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 9.5rem), 1fr));
    gap: var(--s-2);
  }
  .choices button {
    display: flex; align-items: center; gap: var(--s-2); min-height: var(--tap-min); padding: var(--s-2) var(--s-3);
    background: var(--surface); color: var(--text); border-radius: var(--r-md); border: 0;
    text-align: left; font-weight: 700;
  }
  .choices button:active { transform: scale(0.97); }
  .emoji { font-size: 1.25rem; flex: none; }
  .meta { display: flex; flex-direction: column; min-width: 0; line-height: 1.2; }
  .meta b { font-size: 0.94rem; }
  .meta small { font-size: 0.85rem; color: var(--text-faint); font-weight: 600; }
</style>
