<script lang="ts">
  import { untrack } from 'svelte';
  import { route } from './lib/router.svelte';
  import { GAMES } from './app.config';
  import { noteOpened } from './lib/gamesPage.svelte';
  import Home from './pages/Home.svelte';
  import Games from './pages/Games.svelte';
  import Settings from './pages/Settings.svelte';
  import History from './pages/History.svelte';
  import Crashed from './pages/Crashed.svelte';
  import Joined from './pages/Joined.svelte';
  import { communityGames, tabOf } from './lib/communityView';
  import Tooltip from './components/Tooltip.svelte';
  import ShareNote from './components/ShareNote.svelte';
  import { acceptInvite } from './lib/join';
  import { applyDisplay } from './lib/settings.svelte';
  import { updates } from './lib/updates.svelte';

  // Games load on demand; the service worker has them cached, so this is instant offline too.
  const games: Record<string, () => Promise<{ default: any }>> = {
    forehead: () => import('./games/forehead/Game.svelte'),
    dial: () => import('./games/dial/Game.svelte'),
    gibberish: () => import('./games/gibberish/Game.svelte'),
    quiz: () => import('./games/quiz/Game.svelte'),
    taboo: () => import('./games/taboo/Game.svelte'),
    quick: () => import('./games/quick/Game.svelte'),
    snark: () => import('./games/snark/Game.svelte'),
    salad: () => import('./games/salad/Game.svelte'),
    brawl: () => import('./games/brawl/Game.svelte'),
    sketch: () => import('./games/sketch/Game.svelte'),
    hand: () => import('./games/hand/Game.svelte'),
    odd: () => import('./games/odd/Game.svelte'),
    rather: () => import('./games/rather/Game.svelte'),
    fish: () => import('./games/fish/Game.svelte'),
    trivia: () => import('./games/trivia/Game.svelte'),
    likely: () => import('./games/likely/Game.svelte'),
    big2: () => import('./games/big2/Game.svelte'),
    holdem: () => import('./games/holdem/Game.svelte'),
    spoons: () => import('./games/spoons/Game.svelte'),
    eights: () => import('./games/eights/Game.svelte'),
    reveal: () => import('./games/reveal/Game.svelte'),
    who: () => import('./games/who/Game.svelte'),
    raid: () => import('./games/raid/Game.svelte'),
    snake: () => import('./games/snake/Game.svelte'),
    cross: () => import('./games/cross/Game.svelte'),
    copycat: () => import('./games/copycat/Game.svelte'),
    sweet: () => import('./games/sweet/Game.svelte'),
    pong: () => import('./games/pong/Game.svelte'),
    solitaire: () => import('./games/solitaire/Game.svelte'),
  };

  const segment = $derived(route.path.split('/').filter(Boolean)[0] ?? '');

  // Include History and QR links. A move within the same game doesn't rewrite preferences.
  $effect(() => {
    const game = GAMES.find(g => g.id === segment);
    if (game) untrack(() => noteOpened(game.id));
  });

  const remakeFromGame = $derived(route.params.get('from'));

  function openGame(game: string, from: string | null) {
    const page = games[game]();
    if (!from) return page;
    // Remake makers read their source synchronously when they mount.
    const source = import('./lib/packs/builtins').then((b) => b.ensureBuiltins(from)).catch(() => {});
    return Promise.all([page, source]).then(([mod]) => mod);
  }

  // An invite link (#/join/<key>): the key is stored and wiped from the address bar at once,
  // then a short page says whether it worked, until its button or any other page closes it.
  let invite = $state<'ok' | 'broken' | null>(null);
  $effect.pre(() => {
    if (segment !== 'join') {
      if (segment !== '') invite = null;
      return;
    }
    const path = route.path;
    invite = untrack(() => acceptInvite(path)) ? 'ok' : 'broken';
  });

  // The Community page, while the library is on (a wizard server); otherwise its address shows Home.
  const community = communityGames();
  const communityPage = () => import('./pages/CommunityPage.svelte');

  // What's new: its text loads only when it is opened.
  const newsPage = () => import('./pages/News.svelte');

  // Text size and spacing follow the settings at once, and the text is Normal on a screen the
  // room reads from across it (lib/farRead.ts), back to the setting when it is left.
  $effect(() => applyDisplay(route.path));

  // The page glow and every default accent follow the game on screen (Community: the open tab's;
  // the main menu and the Games page: the default).
  $effect(() => {
    const id = segment === 'community' ? tabOf(route.path, community) : segment;
    const game = GAMES.find((g) => g.id === id);
    document.documentElement.style.setProperty('--accent', game ? game.accent : 'var(--c-gibberish)');
  });
</script>

{#if invite}
  <Joined ok={invite === 'ok'} ondone={() => (invite = null)} />
{:else if segment === 'join'}
  <!-- the invite effect takes it from here -->
{:else if segment === '' }
  <Home />
{:else if segment === 'games'}
  <Games />
{:else if segment === 'settings'}
  <Settings />
{:else if segment === 'history'}
  <History />
{:else if segment === 'new'}
  <svelte:boundary>
    {#await newsPage() then mod}
      <mod.default />
    {/await}
    {#snippet failed(error, reset)}
      <Crashed game={segment} {error} {reset} />
    {/snippet}
  </svelte:boundary>
{:else if segment === 'community' && community.length}
  <svelte:boundary>
    {#await communityPage() then mod}
      <mod.default />
    {/await}
    {#snippet failed(error, reset)}
      <Crashed game={segment} {error} {reset} />
    {/snippet}
  </svelte:boundary>
{:else if games[segment]}
  <svelte:boundary>
    {#key remakeFromGame}
      {#await openGame(segment, remakeFromGame) then mod}
        <mod.default />
      {/await}
    {/key}
    {#snippet failed(error, reset)}
      <Crashed game={segment} {error} {reset} />
    {/snippet}
  </svelte:boundary>
{:else}
  <Home />
{/if}

{#await import('./components/fizz/Fizz.svelte') then fizz}<fizz.default />{:catch}<!-- the app works without him -->{/await}
{#if updates.asking}{#await import('./components/UpdatePopup.svelte') then popup}<popup.default />{/await}{/if}
<ShareNote />
<Tooltip />
