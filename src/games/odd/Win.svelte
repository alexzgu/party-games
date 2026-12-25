<script lang="ts">
  import Screen from '../../components/Screen.svelte';
  import Button from '../../components/Button.svelte';
  import Champion from '../../components/Champion.svelte';
  import Confetti from './Confetti.svelte';
  import Board from './Board.svelte';
  import { playerColor } from './ui';
  import { joinNames, leaders, type GameState } from './logic';

  // Game over: the top score (several names on a tie), the standings, and Play again with the
  // same players, packs and options.
  let { game, error = '', onagain, onsetup, onhome }: { game: GameState; error?: string; onagain: () => void; onsetup: () => void; onhome: () => void } = $props();
  const top = $derived(leaders(game));
  const best = $derived(game.players[top[0]].score);
</script>

<Confetti count={70} />

<Screen title="Game over" onback={onhome} backLabel="Home">
  <Champion name={joinNames(top.map((i) => game.players[i].name))} color={playerColor(top[0])}
    line="{top.length > 1 ? 'tie' : 'wins'} with {best} {best === 1 ? 'point' : 'points'} after {game.rounds} rounds" />
  <Board {game} {top} />
  {#if error}<p class="error" role="alert">{error}</p>{/if}

  {#snippet actions()}
    <Button size="lg" onclick={onagain} tip="Same players, packs and options, scores back to zero">Play again</Button>
    <Button variant="secondary" onclick={onsetup}>Setup</Button>
    <Button variant="ghost" size="sm" onclick={onhome}>Home</Button>
  {/snippet}
</Screen>

<style>
  .error { color: var(--bad-ink); text-align: center; margin-top: var(--s-3); }
</style>
