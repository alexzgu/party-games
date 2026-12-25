<script lang="ts">
  // Copycat. #/copycat (setup) and #/copycat/play replace each other in history, so Back from
  // either leaves for the Games page. The game going on is kept through a reload, or to resume later.
  import { gameName } from '../../app.config';
  import { back, go, route } from '../../lib/router.svelte';
  import Setup from './Setup.svelte';
  import Play from './Play.svelte';
  import { newGame, type Game } from './logic';
  import { loadGame, saveGame, type Setup as Choice } from './store';

  let game = $state.raw<Game | null>(loadGame());
  const playing = $derived(route.path.split('/')[2] === 'play');

  function start(names: string[], { solo, lives, remind }: Choice) {
    game = newGame(solo ? [] : names, { lives, remind });
    saveGame(game);
    go('/copycat/play', true);
  }
  // A play link with no game (an old address) goes to setup.
  $effect(() => { if (playing && !game) go('/copycat', true); });
</script>

{#if playing && game}
  <Play title={gameName('copycat')} first={game} onleave={() => { game = loadGame(); go('/copycat', true); }} />
{:else}
  <Setup saved={game} onresume={() => go('/copycat/play', true)} onstart={start} onhome={() => back('/games')} />
{/if}
