<script lang="ts">
  import { APP, GAMES } from '../app.config';
  import { go } from '../lib/router.svelte';
  import { unlockAudio, sfx } from '../lib/sound';
  import { haptic } from '../lib/haptics';
  import { forgetListings } from '../lib/communityCache';
  import { communityGames } from '../lib/communityView';
  import GameCard from '../components/GameCard.svelte';
  import Popup from '../components/Popup.svelte';
  import { sortGames } from '../lib/gamesView';
  import { freshOrder, gamesPage } from '../lib/gamesPage.svelte';
  import { homeGroups } from '../lib/homeGroups';

  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let showInstall = $state(false);

  const sections = homeGroups(GAMES);
  const rooms = sortGames(GAMES.filter(g => g.tags.includes('Own phones')), 'az', {});
  const recent = $derived(sortGames(GAMES.filter(g => gamesPage.opened[g.id]), 'recent', gamesPage.opened));
  let picker = $state<'join' | 'recent' | null>(null);

  function open(path: string) {
    sfx.tap();
    haptic.light();
    go('/' + path);
  }

  // The Games page opened anew: its Recent order takes in the games opened since.
  function openAllGames() {
    freshOrder();
    open('games');
  }

  // The Community page, while the library is on; opened anew, so its lists load fresh.
  const community = communityGames().length > 0;
  function openCommunity() {
    forgetListings();
    open('community');
  }
</script>

<div class="home">
  <header class="top pinned-bg pinned-lift">
    <div class="brand">
      <span class="logo" aria-hidden="true">🎲</span>
      <h1>{APP.name}</h1>
    </div>
    <div class="tools">
      {#if community}
        <button class="gear" aria-label="Community packs" onclick={openCommunity} data-tip="Browse packs friends made">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-width="2" d="M3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 0 0 0 18M12 3a13.5 13.5 0 0 1 0 18"/></svg>
        </button>
      {/if}
      <button class="gear" aria-label="History" onclick={() => go('/history')} data-tip="Finished rounds and games on this device, with scores">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M3.5 12a8.5 8.5 0 1 0 2.5-6M3.5 4v4h4M12 7.5V12l3 2"/></svg>
      </button>
      <button class="gear" aria-label="Settings" onclick={() => go('/settings')} data-tip="Your username, sound, colors, text size, tilt and the wizard">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1c.5.4 1.1.7 1.7 1l.4 2.5h4l.4-2.5c.6-.3 1.2-.6 1.7-1l2.4 1 2-3.4-2-1.6ZM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z" transform="translate(-1 0)"/></svg>
      </button>
    </div>
  </header>

  <div class="shortcuts">
    <button class="join" aria-haspopup="dialog" onclick={() => picker = 'join'}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5M3 12h12m-5-5 5 5-5 5"/></svg>
      Join room
    </button>
    {#if recent.length}
      <button aria-haspopup="dialog" onclick={() => picker = 'recent'}>Recent</button>
    {/if}
    <button onclick={openAllGames} data-tip="Filter or sort all games">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/></svg>
      Filter
    </button>
  </div>

  <div class="sections">
    {#each sections as sec, si (sec.id)}
      <section class="group" aria-labelledby={sec.title ? `home-sec-${sec.id}` : undefined}>
        {#if sec.title}
          <div class="group-head">
            <h2 id="home-sec-{sec.id}">{sec.title}</h2>
            {#if sec.note}<p class="note">{sec.note}</p>{/if}
          </div>
        {/if}
        <div class="rows">
          {#each sec.games as g, gi (g.id)}
            <GameCard emoji={g.emoji} name={g.name} sub={g.players} description={g.description} accent={g.accent} delay={Math.min((si * 3 + gi) * 45, 360)} onclick={() => { unlockAudio(); open(g.id); }} />
          {/each}
        </div>
      </section>
    {/each}
  </div>

  {#if !standalone}
    <div class="install">
      <button class="install-btn" onclick={() => (showInstall = !showInstall)} aria-expanded={showInstall} data-tip="Shows how to install the app on this device">
        📲 Install help
      </button>
      {#if showInstall}
        <p class="how fade-in">
          {#if ios}
            In Safari, tap <b>Share</b> <span aria-hidden="true">⎋</span> then <b>Add to Home Screen</b>. Open it from the new icon.
          {:else}
            In Chrome, tap the <b>⋮</b> menu then <b>Add to Home screen</b> (or <b>Install app</b>).
          {/if}
          Once the app finishes downloading, you can play on one phone offline. Rooms, Community and AI pack creation need an internet connection.
        </p>
      {/if}
    </div>
  {/if}
</div>

{#if picker}
  {@const joining = picker === 'join'}
  <Popup title={joining ? 'Join a room' : 'Recent games'} onclose={() => picker = null}>
    {#if joining}
      <p class="instructions">Scan the host’s QR code with your camera, or pick the game below to enter its code.</p>
    {/if}
    <div class="choices">
      {#each joining ? rooms : recent as game (game.id)}
        <button onclick={() => { unlockAudio(); open(game.id + (joining ? '/join' : '')); }}>
          <span aria-hidden="true">{game.emoji}</span>{game.name}
        </button>
      {/each}
    </div>
  </Popup>
{/if}

<style>
  .home {
    --gutter-l: calc(var(--safe-left) + var(--s-4));
    --gutter-r: calc(var(--safe-right) + var(--s-4));
    max-width: 640px; margin: 0 auto;
    padding: 0 var(--gutter-r) calc(var(--safe-bottom) + var(--s-6)) var(--gutter-l);
    display: flex; flex-direction: column; gap: var(--s-4); min-height: 100dvh;
  }
  /* Pinned, edge to edge, in the page's own background: Community, History and Settings are always in reach. */
  .top {
    position: sticky; top: 0; z-index: var(--z-pinned); display: flex; align-items: center; justify-content: space-between; gap: var(--s-2);
    margin: 0 calc(-1 * var(--gutter-r)) calc(-1 * var(--s-2)) calc(-1 * var(--gutter-l));
    padding: calc(var(--safe-top) + var(--s-4)) var(--gutter-r) var(--s-2) var(--gutter-l);
  }
  .tools { display: flex; gap: 6px; flex: none; }
  .brand { display: flex; align-items: center; gap: var(--s-2); min-width: 0; }
  .brand h1 { font-size: clamp(1.35rem, 5.5vw, 1.9rem); white-space: nowrap; }
  .logo { font-size: 2rem; flex: none; }
  .gear { width: 44px; height: 44px; border-radius: var(--r-pill); border: 0; background: var(--surface); display: grid; place-items: center; color: var(--text-dim); flex: none; }
  .sections { margin-top: var(--s-2); display: flex; flex-direction: column; gap: var(--s-5); }
  .group { display: flex; flex-direction: column; gap: var(--s-2); }
  .group-head { display: flex; flex-direction: column; gap: 2px; padding: 0 var(--s-1); }
  .group-head h2 {
    margin: 0; font-family: var(--font-body); font-size: 0.86rem; font-weight: 800;
    text-transform: uppercase; letter-spacing: 0.08em; color: var(--text-dim);
  }
  .note { margin: 0; font-size: 0.88rem; color: var(--text-faint); font-weight: 500; }
  .rows { display: flex; flex-direction: column; gap: var(--s-3); }
  .shortcuts { display: flex; gap: var(--s-2); }
  .shortcuts button, .choices button {
    display: flex; align-items: center; gap: var(--s-2); min-height: var(--tap-min); padding: var(--s-2);
    background: var(--surface); color: var(--text); border-radius: var(--r-md); border: 0;
    font-size: .95rem; font-weight: 700;
  }
  .shortcuts button { justify-content: center; flex: 1 1 auto; }
  .shortcuts .join { background: var(--accent); color: var(--on-accent); }
  .shortcuts svg { width: 1.2rem; height: 1.2rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
  .shortcuts button:active, .choices button:active { transform: scale(.97); }
  .instructions { color: var(--text-dim); margin-bottom: var(--s-4); }
  .choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr)); gap: var(--s-2); }
  .choices button { text-align: left; padding-inline: var(--s-3); }
  .choices span { font-size: 1.2rem; }
  @media (max-width: 359.98px) {
    .shortcuts svg { display: none; }
    .logo { display: none; }
  }
  .install-btn { width: 100%; min-height: var(--tap); border-radius: var(--r-md); border: 1.5px dashed var(--line-strong); background: transparent; color: var(--text-dim); font-weight: 600; }
  .how { color: var(--text-dim); padding: var(--s-3) var(--s-2); font-size: 0.95rem; }
</style>
