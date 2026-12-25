<script lang="ts">
  // Copycat. #/copycat (setup) and #/copycat/play replace each other in history, so Back from
  // either leaves for the Games page. A game lasts minutes and is not kept across a reload.
  import { gameName } from '../../app.config';
  import { back, go, route } from '../../lib/router.svelte';
  import Setup from './Setup.svelte';
  import Play from './Play.svelte';
  import { newGame, type Game } from './logic';
  import type { Setup as Choice } from './store';

  let game = $state.raw<Game | null>(null);
  const playing = $derived(route.path.split('/')[2] === 'play');

  function start(names: string[], { solo, lives, remind }: Choice) {
    game = newGame(solo ? [] : names, { lives, remind });
    go('/copycat/play', true);
  }
  // A play link with no game (a reload) goes to setup.
  $effect(() => { if (playing && !game) go('/copycat', true); });
</script>

{#if playing && game}
  <Play title={gameName('copycat')} first={game} onleave={() => go('/copycat', true)} />
{:else}
  <Setup onstart={start} onhome={() => back('/games')} />
{/if}
