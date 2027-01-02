<script lang="ts">
  import { GAMES, gameName, type GameId, type PackGameId } from '../../app.config';
  import Button from '../Button.svelte';
  import Fizzwick from '../Fizzwick.svelte';
  import Popup from '../Popup.svelte';
  import { communityGames } from '../../lib/communityView';
  import { PACK_GAMES, packGameFor, takesPacks, understand, type Act, type Change } from '../../lib/fizz/commands';
  import { aboutPage } from '../../lib/fizz/explain';
  import { asksToLeave, fizz } from '../../lib/fizz/fizz.svelte';
  import { matchCoach } from '../../lib/fizz/matchHelp.svelte';
  import { crowd, gamesPage } from '../../lib/gamesPage.svelte';
  import { randomGame, seats } from '../../lib/gamesView';
  import { haptic } from '../../lib/haptics';
  import { makePath } from '../../lib/makePath';
  import { back, backHome, go, onRouteChange, route } from '../../lib/router.svelte';
  import { applyTheme, choose, saveSettings, settings } from '../../lib/settings.svelte';
  import { sfx, unlockAudio } from '../../lib/sound';
  import { hasKey } from '../../lib/wizardRoute';

  // What Fizzwick offers when tapped: "What's this?", a box for a plain request (commands.ts; no
  // AI) and a few examples that fit the page. Small changes are done at once with Undo; he asks
  // before leaving a page where something could end.
  const here = GAMES.find((g) => g.id === route.path.split('/')[1])?.id ?? null;
  const coach = $derived(matchCoach.current?.game === here ? matchCoach.current : null);
  const packGame = packGameFor(here);
  const EXAMPLES = here
    ? ['How do I play?', ...(packGame ? ['Make a pack about '] : []), 'Main menu']
    : ['Pick a game for me', 'Make a pack about ', settings.theme === 'dark' ? 'Light mode' : 'Dark mode', 'Bigger text'];

  let text = $state('');
  let say = $state(`${aboutPage(route.path)} What can I do for you?`);
  let undo = $state<(() => void) | null>(null);
  /** Something he does once the player says yes. */
  let sure = $state<(() => void) | null>(null);
  /** A pack asked for without its game. */
  let which = $state<{ about: string; count: number | null } | null>(null);
  let thinking = $state(false);
  let ac: AbortController | null = null;
  let box: HTMLInputElement | undefined = $state();

  $effect(() => { if (matchMedia('(pointer: fine)').matches) box?.focus(); });
  $effect(() => () => ac?.abort());

  const cancelCoach = () => {
    ac?.abort();
    ac = null;
    thinking = false;
  };
  const close = () => { cancelCoach(); fizz.open = false; };
  $effect(() => onRouteChange(close));

  function leave(then: () => void) {
    if (!asksToLeave(route.path)) { close(); then(); return; }
    say = 'That leaves this page, and whatever isn’t finished here. Go?';
    sure = () => { close(); then(); };
  }

  function apply(change: Change) {
    Object.assign(settings, { [change.key]: change.value });
    if (change.key === 'textSize' || change.key === 'spacing') choose(change.key);
    else saveSettings();
    if (change.key === 'theme') applyTheme();
  }

  function make(game: PackGameId, about: string, count: number | null) {
    const path = makePath(game);
    if (route.path === path) { fizz.wish = { game, about, count }; close(); return; }
    leave(() => { fizz.wish = { game, about, count }; go(path); });
  }

  /** Opens the rules on the page, which may still be on its way. */
  function rules(tries = 20) {
    const q = document.querySelector<HTMLElement>('button[aria-label^="How to play"]');
    if (q) q.click();
    else if (tries) setTimeout(() => rules(tries - 1), 150);
  }

  function run(act: Act) {
    undo = null; sure = null; which = null;
    switch (act.do) {
      case 'point': point(); return;
      case 'set': {
        const was = { key: act.change.key, value: settings[act.change.key] } as Change;
        apply(act.change);
        say = act.say;
        if (was.value !== act.change.value) undo = () => { apply(was); undo = null; say = 'Put back the way it was.'; };
        return;
      }
      case 'make':
        if (act.game) make(act.game, act.about, act.count);
        else { which = { about: act.about, count: act.count }; say = act.about ? `A pack about ${act.about}. For which game?` : 'A new pack! For which game?'; }
        return;
      case 'rules':
        if (act.game && act.game !== here) { const id = act.game; leave(() => { go(`/${id}`); rules(); }); }
        else if (here && document.querySelector('button[aria-label^="How to play"]')) { close(); setTimeout(rules, 60); }
        else say = here ? 'The rules aren’t on this screen. Try the game’s first page.' : 'Which game? Say “how do I play Snake”.';
        return;
      case 'random': {
        const g = randomGame(GAMES.filter((x) => seats(x.players, crowd.n)), gamesPage.opened);
        if (g) leave(() => go(`/${g.id}`));
        else say = 'No games fit that group size right now.';
        return;
      }
      case 'back': leave(() => back()); return;
      case 'go': {
        if (act.path === '/community' && !communityGames().length) { say = 'There’s no Community here yet.'; return; }
        const at = route.path;
        if (act.path.split('?')[0] === at) { say = 'You’re already here.'; return; }
        leave(() => (act.path === '/' ? backHome() : go(act.path)));
        return;
      }
      default: say = 'That one’s beyond me. I can open games, make packs, change settings and explain buttons.';
    }
  }

  async function ask(e?: SubmitEvent) {
    e?.preventDefault();
    const t = text.trim();
    if (!t) return;
    unlockAudio();
    sfx.tap();
    haptic.light();
    cancelCoach();
    undo = null; sure = null; which = null;
    text = '';
    if (coach) {
      const instant = coach.answer(t);
      if (instant !== null) {
        say = instant;
        return;
      }
    }
    const act = understand(t, here, settings);
    if (act.do === 'lost' && coach?.context && hasKey()) {
      const ctrl = new AbortController();
      ac = ctrl;
      thinking = true;
      say = 'Thinking…';
      try {
        const { askMatchCoach } = await import('../../lib/fizz/aiCoach');
        if (ctrl.signal.aborted || ac !== ctrl) return;
        const reply = await askMatchCoach(t, coach.context(), ctrl.signal);
        if (!ctrl.signal.aborted && ac === ctrl) {
          thinking = false;
          ac = null;
          say = reply || 'Try one of the quick questions below!';
        }
      } catch {
        if (!ctrl.signal.aborted && ac === ctrl) {
          thinking = false;
          ac = null;
          say = 'My crystal ball is fuzzy right now — try one of the quick questions below!';
        }
      }
      return;
    }
    run(act);
  }

  function example(t: string) {
    if (t.endsWith(' ')) { text = t; box?.focus(); return; } // one to finish
    text = t;
    ask();
  }

  function point() {
    unlockAudio();
    sfx.tap();
    cancelCoach();
    fizz.open = false;
    fizz.pointing = true;
  }

  function pick(id: GameId) {
    const w = which;
    if (w && takesPacks(id)) { which = null; make(id, w.about, w.count); }
  }
</script>

<Popup title={coach?.title ? `Fizzwick · ${coach.title}` : 'Fizzwick'} onclose={close}>
  <div class="stack">
    <div role="status" aria-busy={thinking}><Fizzwick>{say}</Fizzwick></div>
    {#if sure}
      <div class="row"><Button onclick={sure}>Go</Button><Button variant="secondary" onclick={() => { sure = null; say = 'Staying put.'; }}>Stay</Button></div>
    {:else if which}
      <div class="chips">{#each PACK_GAMES as g (g.id)}<button type="button" onclick={() => pick(g.id)}><span aria-hidden="true">{g.emoji}</span> {gameName(g.id)}</button>{/each}</div>
      {#if !hasKey()}<p class="faint">Writing packs takes the magic words. I’ll ask for them there.</p>{/if}
    {:else}
      {#if undo}<Button size="sm" variant="secondary" onclick={undo}>Undo</Button>{/if}
      <form onsubmit={ask}>
        <input bind:this={box} bind:value={text} placeholder={coach ? 'Ask about your hand or rules…' : 'e.g. start Snake'} aria-label="Tell Fizzwick what to do" maxlength="300" autocomplete="off" enterkeyhint="go" />
        <Button type="submit" disabled={!text.trim()}>Go</Button>
      </form>
      {#if coach}
        <div class="chips">{#each coach.chips as c (c.ask)}<button type="button" data-tip={c.ask} onclick={() => example(c.ask)}>{c.label}</button>{/each}</div>
      {:else}
        <div class="chips">{#each EXAMPLES as t (t)}<button type="button" onclick={() => example(t)}>{t.trim()}{t.endsWith(' ') ? '…' : ''}</button>{/each}</div>
      {/if}
      <Button variant="secondary" onclick={point}>👆 What’s this?</Button>
    {/if}
  </div>
</Popup>

<style>
  form, .row { display: flex; gap: var(--s-2); }
  input { flex: 1; min-width: 0; }
  form > :global(.btn) { width: auto; flex: none; }
  .chips { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .chips button { min-height: 44px; padding: 0 var(--s-3); border-radius: var(--r-pill); border: 1.5px solid var(--line-strong); background: var(--surface); color: var(--text); font-weight: 600; }
  p { margin: 0; }
</style>
