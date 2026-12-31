<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { APP, GAMES } from '../app.config';
  import { go } from '../lib/router.svelte';
  import { unlockAudio, sfx } from '../lib/sound';
  import { haptic } from '../lib/haptics';
  import { forgetListings } from '../lib/communityCache';
  import { communityGames } from '../lib/communityView';
  import { cleanCode, isCode } from '../lib/room/code';
  import { fetchTurnServers, lookupRoom } from '../lib/room/directory';
  import Button from '../components/Button.svelte';
  import GameCard from '../components/GameCard.svelte';
  import Popup from '../components/Popup.svelte';
  import CategoryEditor from '../components/CategoryEditor.svelte';
  import CategoryMenu from '../components/CategoryMenu.svelte';
  import CrowdButton from '../components/CrowdButton.svelte';
  import { categories, randomGame, shownGames, sortGames, togglePick, type Category } from '../lib/gamesView';
  import { crowd, freshOrder, gamesPage, homePicks } from '../lib/gamesPage.svelte';
  import { homeGroups } from '../lib/homeGroups';
  import { seasonOf, SEASON_LOGO } from '../lib/festive';
  import { settings } from '../lib/settings.svelte';
  import { markNewsSeen, NEWS, newsWaiting } from '../lib/newsLatest';
  import FizzButton from '../components/fizz/FizzButton.svelte';
  import Festive from '../components/Festive.svelte';
  import FestiveLights from '../components/FestiveLights.svelte';

  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let showInstall = $state(false);
  const season = settings.festive ? seasonOf(new Date()) : null;

  // The newest update, until it is opened or closed (What's new, in the header, always stays).
  let news = $state(newsWaiting(Object.keys(gamesPage.opened).length > 0));
  function closeNews() {
    markNewsSeen();
    news = false;
  }

  // The categories picked here narrow the page to one list; none picked shows the groups.
  const cats = $derived(categories(gamesPage.own));
  const picked = $derived(homePicks.ids.filter((id) => cats.some((c) => c.id === id)));
  const fit = $derived(shownGames({ ...gamesPage, order: 'default', picked }, GAMES, {}, crowd.n));
  const sections = $derived(picked.length ? [{ id: 'picked', title: '', note: undefined, games: fit }] : homeGroups(fit));
  /** The category editor: open on an own category, or on a new one (null); closed when false. */
  let editing = $state<Category | null | false>(false);
  let menu: CategoryMenu | undefined = $state();
  async function doneEditing() {
    editing = false;
    await tick(); // the editor's focus goes back first; when what opened it is gone, the search takes it
    menu?.refocus();
  }

  const rooms = sortGames(GAMES.filter(g => g.tags.includes('Own phones')), 'az', {});
  const recent = $derived(sortGames(GAMES.filter(g => gamesPage.opened[g.id]), 'recent', gamesPage.opened));
  let picker = $state<'join' | 'recent' | null>(null);
  let joinCode = $state('');
  let looking = $state(false);
  let lookupMiss = $state(false);
  let manualPicker = $state(false);
  let joinGen = 0;

  function openJoin() {
    joinGen++;
    joinCode = '';
    looking = false;
    lookupMiss = false;
    manualPicker = false;
    picker = 'join';
    void fetchTurnServers();
  }

  function closePicker() {
    joinGen++;
    picker = null;
    looking = false;
  }

  async function submitJoin() {
    const code = cleanCode(joinCode);
    if (!isCode(code) || looking) return;
    const gen = ++joinGen;
    unlockAudio();
    looking = true;
    lookupMiss = false;
    const game = await lookupRoom(code);
    if (gen !== joinGen || picker !== 'join') return;
    looking = false;
    if (game) {
      picker = null;
      open(`${game}/join?code=${code}`);
    } else {
      lookupMiss = true;
      manualPicker = true;
    }
  }

  function open(path: string) {
    sfx.tap();
    haptic.light();
    go('/' + path);
  }

  // The picture beside the app's name is the button: it tumbles, then opens a random game.
  let rolling = $state(false);
  let roll: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => { clearTimeout(roll); joinGen++; });
  function openRandom() {
    const game = randomGame(fit, gamesPage.opened, Math.random, crowd.n);
    if (!game || rolling) return;
    unlockAudio();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { open(game.id); return; }
    rolling = true;
    sfx.tick();
    roll = setTimeout(() => open(game.id), 420);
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

{#if season}<Festive {season} />{/if}
<div class="home" class:five={settings.fizzwick === 'header'}>
  <header class="top pinned-bg pinned-lift" class:lit={season}>
    <div class="brand">
      <button class="logo" class:rolling disabled={!fit.length} onclick={openRandom} aria-label="Random game" data-tip="Opens a random game from the ones shown">{season ? SEASON_LOGO[season] : '🎲'}</button>
      <h1>{APP.name}</h1>
    </div>
    <div class="tools">
      <FizzButton />
      <button class="gear" class:unread={news} aria-label={news ? 'What’s new, unread' : 'What’s new'} onclick={() => open('new')} data-tip="What changed in every update">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 9.5v5h3l9 4.5V5L7 9.5H4ZM8 14.8l1.2 5.2h2.6l-1-3.8M19.5 9.5a4 4 0 0 1 0 5"/></svg>
      </button>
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
    {#if season}<FestiveLights />{/if}
  </header>

  {#if news}
    <div class="news">
      <button class="news-open" onclick={() => open('new')}><span aria-hidden="true">✨</span><span class="news-text"><b>New:</b> {NEWS.teaser}</span></button>
      <button class="news-x" aria-label="Hide this update" onclick={closeNews}>✕</button>
    </div>
  {/if}

  <div class="shortcuts">
    <button class="join" aria-haspopup="dialog" onclick={openJoin} data-tip="Enter a 4-letter room code to join a friend’s game">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5M3 12h12m-5-5 5 5-5 5"/></svg>
      Join room
    </button>
    {#if recent.length}
      <button aria-haspopup="dialog" onclick={() => { joinGen++; picker = 'recent'; }}>Recent</button>
    {/if}
    <button onclick={openAllGames} data-tip="Every game in one list, sorted as you like">All games</button>
  </div>

  <div class="find">
    <CategoryMenu bind:this={menu} categories={cats} {picked} onedit={(c) => (editing = c)}
      ontoggle={(id) => (homePicks.ids = togglePick({ ...gamesPage, picked }, id).picked)} onclear={() => (homePicks.ids = [])} />
    <CrowdButton />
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
            <GameCard emoji={g.emoji} name={g.name} players={g.players} description={g.description} accent={g.accent} delay={Math.min((si * 3 + gi) * 45, 360)} onclick={() => { unlockAudio(); open(g.id); }} />
          {/each}
        </div>
      </section>
    {/each}
    {#if !fit.length}<p class="note">No games fit. Clear a category{crowd.n ? ' or how many you are' : ''} to see more.</p>{/if}
  </div>

  {#if !standalone}
    <div class="install">
      <button class="foot-btn" onclick={() => (showInstall = !showInstall)} aria-expanded={showInstall} data-tip="Shows how to install the app on this device">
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

{#if editing !== false}<CategoryEditor category={editing} onclose={doneEditing} />{/if}

{#if picker}
  {@const joining = picker === 'join'}
  <Popup title={joining ? 'Join a room' : 'Recent games'} onclose={closePicker}>
    {#if joining}
      <p class="instructions">Enter the 4-letter code from the host, or scan their QR code with your camera.</p>
      <form class="join-form" onsubmit={(e) => { e.preventDefault(); void submitJoin(); }}>
        <label class="code-field">
          <span>Room code</span>
          <input
            class="code-input"
            type="text"
            value={joinCode}
            maxlength={6}
            oninput={(e) => {
              joinCode = cleanCode(e.currentTarget.value);
              e.currentTarget.value = joinCode;
              lookupMiss = false;
            }}
            placeholder="BCDF"
            autocapitalize="characters"
            autocomplete="off"
            spellcheck="false"
            enterkeyhint="go"
            disabled={looking}
          />
        </label>
        <Button type="submit" size="lg" disabled={!isCode(joinCode) || looking} tip="Finds the room for this 4-letter code and joins it">
          {looking ? 'Finding room…' : 'Join'}
        </Button>
      </form>
      {#if lookupMiss}
        <p class="miss" role="status">Couldn’t find that room automatically — pick the game below.</p>
      {/if}
      {#if manualPicker}
        <div class="choices">
          {#each rooms as game (game.id)}
            <button
              type="button"
              onclick={() => {
                joinGen++;
                unlockAudio();
                const code = cleanCode(joinCode);
                picker = null;
                open(isCode(code) ? `${game.id}/join?code=${code}` : `${game.id}/join`);
              }}
              data-tip="Join a {game.name} room"
            >
              <span aria-hidden="true">{game.emoji}</span>{game.name}
            </button>
          {/each}
        </div>
      {:else}
        <button type="button" class="manual-link" onclick={() => (manualPicker = true)} data-tip="Pick the game yourself instead of automatic room lookup">
          Or pick a game manually
        </button>
      {/if}
    {:else}
      <div class="choices">
        {#each recent as game (game.id)}
          <button type="button" onclick={() => { unlockAudio(); picker = null; open(game.id); }} data-tip="Open {game.name}">
            <span aria-hidden="true">{game.emoji}</span>{game.name}
          </button>
        {/each}
      </div>
    {/if}
  </Popup>
{/if}

<style>
  .home {
    position: relative; z-index: 1; /* over the festive snow */
    --gutter-l: calc(var(--safe-left) + var(--s-4));
    --gutter-r: calc(var(--safe-right) + var(--s-4));
    max-width: 640px; margin: 0 auto;
    padding: 0 var(--gutter-r) calc(var(--safe-bottom) + var(--s-6)) var(--gutter-l);
    display: flex; flex-direction: column; gap: var(--s-4); min-height: 100dvh;
  }
  /* Pinned, edge to edge, in the page's own background: What's new, Community, History and Settings are always in reach. */
  .top {
    position: sticky; top: 0; z-index: var(--z-pinned); display: flex; align-items: center; justify-content: space-between; gap: var(--s-2);
    margin: 0 calc(-1 * var(--gutter-r)) calc(-1 * var(--s-2)) calc(-1 * var(--gutter-l));
    padding: calc(var(--safe-top) + var(--s-4)) var(--gutter-r) var(--s-2) var(--gutter-l);
  }
  /* Room for the string of lights (FestiveLights) above the buttons. */
  .top.lit { padding-bottom: calc(var(--s-2) + 14px); }
  .tools { display: flex; gap: clamp(0px, 1.2vw, 6px); flex: none; }
  .unread { position: relative; }
  .unread::after { content: ''; position: absolute; top: 8px; right: 8px; width: 10px; height: 10px; border-radius: 50%; background: var(--c-pass, var(--accent)); border: 2px solid var(--bg); }
  /* Too narrow for the name beside four buttons: the picture stands for it, and the name is still read out. */
  @media (max-width: 350px) { .brand h1 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); } }
  @media (max-width: 440px) { .five .brand h1 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); } }
  .brand { display: flex; align-items: center; gap: var(--s-2); min-width: 0; }
  .brand h1 { font-size: clamp(1.35rem, 5.5vw, 1.9rem); white-space: nowrap; }
  .logo {
    flex: none; width: var(--tap-min); height: var(--tap-min); margin-left: -6px; padding: 0; display: grid; place-items: center;
    border-radius: var(--r-pill); background: transparent; font-size: 2rem; line-height: 1; transition: transform var(--dur) var(--ease-spring);
  }
  .logo:active { transform: scale(0.88) rotate(-14deg); }
  @media (hover: hover) { .logo:hover:not(:disabled) { transform: rotate(-12deg) scale(1.08); } }
  .logo.rolling { animation: tumble 420ms var(--ease-out); }
  @keyframes tumble { 40% { transform: translateY(-9px) rotate(200deg) scale(1.15); } to { transform: rotate(360deg); } }
  .gear { width: 44px; height: 44px; border-radius: var(--r-pill); border: 0; background: var(--surface); display: grid; place-items: center; color: var(--text-dim); flex: none; }
  .sections { margin-top: var(--s-2); display: flex; flex-direction: column; gap: var(--s-5); }
  .group { container-type: inline-size; display: flex; flex-direction: column; gap: var(--s-2); }
  .group-head { display: flex; flex-direction: column; gap: 2px; padding: 0 var(--s-1); }
  .group-head h2 {
    margin: 0; font-family: var(--font-body); font-size: 0.86rem; font-weight: 800;
    text-transform: uppercase; letter-spacing: 0.08em; color: var(--text-dim);
  }
  .note { margin: 0; font-size: 0.88rem; color: var(--text-faint); font-weight: 500; }
  /* Two tiles a row and one left over: it takes the whole row rather than leave a hole. */
  @container (max-width: 26rem) { .rows > :global(:last-child:nth-child(odd):not(:only-child)) { grid-column: 1 / -1; } }
  .rows { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 8.25rem), 1fr)); gap: var(--s-4) var(--s-3); padding-top: var(--s-1); }
  .news { display: flex; align-items: stretch; border-radius: var(--r-md); border: 1.5px solid color-mix(in srgb, var(--accent) 45%, transparent); background: var(--bg-raised); }
  .news button { border: 0; background: transparent; min-height: var(--tap-min); }
  .news-open { flex: 1; color: var(--text); min-width: 0; display: flex; align-items: center; gap: var(--s-2); padding: var(--s-2) 0 var(--s-2) var(--s-3); text-align: left; font-size: .95rem; }
  .news-text { min-width: 0; overflow-wrap: anywhere; }
  .news-x { flex: none; width: var(--tap-min); padding: 0; color: var(--text-dim); }
  .shortcuts { display: flex; gap: var(--s-2); }
  .find { margin-top: calc(-1 * var(--s-2)); display: flex; gap: var(--s-2); }
  .find > :global(.dropdown) { flex: 1; min-width: 0; }
  .shortcuts button, .choices button {
    display: flex; align-items: center; gap: var(--s-2); min-height: var(--tap-min); padding: var(--s-2);
    background: var(--surface); color: var(--text); border-radius: var(--r-md); border: 0;
    font-size: .95rem; font-weight: 700;
  }
  .shortcuts button { justify-content: center; flex: 1 1 auto; }
  .shortcuts .join { background: var(--accent); color: var(--on-accent); }
  .shortcuts svg { width: 1.2rem; height: 1.2rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
  .shortcuts button:active, .choices button:active { transform: scale(.97); }
  .instructions { color: var(--text-dim); margin: 0 0 var(--s-3); }
  .join-form { display: flex; flex-direction: column; gap: var(--s-3); }
  .code-field { display: flex; flex-direction: column; gap: var(--s-2); font-weight: 700; color: var(--text-dim); }
  .code-input {
    min-height: 56px; font-family: var(--font-display); font-weight: 800; font-size: 2.2rem;
    letter-spacing: 0.28em; text-transform: uppercase; text-align: center; padding: var(--s-3); color: var(--text);
  }
  .code-input::placeholder { color: var(--text-faint); opacity: 0.5; }
  .miss {
    margin: var(--s-3) 0; padding: var(--s-2) var(--s-3); border-radius: var(--r-md); font-weight: 600; font-size: 0.92rem;
    background: color-mix(in srgb, var(--c-pass) 14%, var(--surface));
    border: 1.5px solid color-mix(in srgb, var(--c-pass) 45%, transparent);
  }
  .manual-link {
    display: block; width: 100%; margin-top: var(--s-3); min-height: 44px; border: 0; background: transparent;
    color: var(--text-dim); font-weight: 600; font-size: 0.92rem; text-decoration: underline; text-underline-offset: 3px;
  }
  .choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr)); gap: var(--s-2); margin-top: var(--s-2); }
  .choices button { text-align: left; padding-inline: var(--s-3); }
  .choices span { font-size: 1.2rem; }
  @media (max-width: 359.98px) {
    .shortcuts svg { display: none; }
    .brand { gap: 2px; }
    .brand h1 { font-size: 1.2rem; }
    .tools { gap: 2px; }
  }
  .foot-btn { width: 100%; min-height: var(--tap); border-radius: var(--r-md); border: 1.5px dashed var(--line-strong); background: transparent; color: var(--text-dim); font-weight: 600; }
  .how { color: var(--text-dim); padding: var(--s-3) var(--s-2); font-size: 0.95rem; }
</style>
