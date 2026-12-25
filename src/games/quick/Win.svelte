<script lang="ts">
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import Avatar from './Avatar.svelte';
  import Champion from '../../components/Champion.svelte';
  import Confetti from './Confetti.svelte';
  import { playerColor } from './ui';
  import { standings, winner, type GameState } from './logic';

  let { game, onrematch, onnew, onhome }: { game: GameState; onrematch: () => void; onnew: () => void; onhome: () => void } = $props();
  const w = $derived(Math.max(0, winner(game)));
  const rows = $derived(standings(game));
</script>

<Confetti count={70} />

<Screen title="Game over" onback={onhome} backLabel="Home" split>
  <div class="split-main">
    <Champion name={game.players[w].name} color={playerColor(w)} line="wins with {game.players[w].score} points after {game.log.length} {game.log.length === 1 ? 'turn' : 'turns'}" />
  </div>
  <div class="split-side">
    <ol class="board climb" class:two={rows.length > 5} style:--half={Math.ceil(rows.length / 2)} aria-label="Final scores">
      {#each rows as { player, index }, i (index)}
        <li style:--n={rows.length - 1 - i} class:top={index === w}>
          <Avatar name={player.name} {index} size={34} />
          <span class="pname">{player.name}</span>
          <b class="score">{player.score}</b>
        </li>
      {/each}
    </ol>
  </div>

  {#snippet actions()}
    <Button size="lg" onclick={onrematch} tip="Same players and packs, scores back to zero">Rematch</Button>
    <Button variant="secondary" onclick={onnew}>Setup</Button>
    <Button variant="ghost" size="sm" onclick={onhome}>Home</Button>
  {/snippet}
</Screen>

<style>
  .board { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s-2); }
  li { display: flex; align-items: center; gap: var(--s-3); padding: var(--s-2) var(--s-3); border-radius: var(--r-md); background: var(--surface); min-height: var(--tap-md); }
  li.top { box-shadow: inset 0 0 0 2px var(--c-gold); }
  .pname { flex: 1; min-width: 0; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .score { font-family: var(--font-display); font-size: 1.5rem; font-variant-numeric: tabular-nums; }
  /* A phone on its side (Screen's split): the scores on the left (six players or more in two
     columns, leader first, down the left, names in place of the avatars); the winner, trophy
     beside the name, and the buttons on the right. */
  @media (orientation: landscape) and (max-height: 500px) {
    .board { gap: 6px; }
    li { min-height: 44px; padding: 4px var(--s-3) 4px var(--s-2); }
    .two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(var(--half), auto); grid-auto-flow: column; column-gap: var(--s-2); }
    .two li { gap: var(--s-2); padding-left: var(--s-3); }
    .two :global(.avatar) { display: none; }
  }
</style>
