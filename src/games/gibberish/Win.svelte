<script lang="ts">
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import Scoreboard from './Scoreboard.svelte';
  import Champion from '../../components/Champion.svelte';
  import Confetti from './Confetti.svelte';
  import { playerColor } from './ui';
  import { winner, type GameState } from './logic';

  let { game, onrematch, onnew, onhome }: { game: GameState; onrematch: () => void; onnew: () => void; onhome: () => void } = $props();
  const w = $derived(Math.max(0, winner(game)));
</script>

<Confetti count={70} />

<Screen title="Game over" onback={onhome} backLabel="Home" split>
  <div class="split-main">
    <Champion name={game.players[w].name} color={playerColor(w)} line="wins with {game.players[w].score} points after {game.cardsPlayed} cards" />
  </div>
  <div class="split-side"><Scoreboard {game} /></div>

  {#snippet actions()}
    <Button size="lg" onclick={onrematch} tip="Same players and packs, scores back to zero">Rematch</Button>
    <Button variant="secondary" onclick={onnew}>Setup</Button>
    <Button variant="ghost" size="sm" onclick={onhome}>Home</Button>
  {/snippet}
</Screen>
