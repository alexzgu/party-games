import { builtinItems } from '../../lib/pictures/builtin';
import { defaultSettings, guess, join, newGame, pause, start, step } from './logic';
import { hostView, phoneView } from './view';

/** Fixed host and phone previews produced through the same projections as a live game. */
export function demo(key: string, phone: boolean, pid = 'a') {
  const settings = defaultSettings(key === 'draw' ? 'draw' : 'builtin');
  let game = newGame('picture-demo', 'DEMO', settings);
  for (const [id, name] of [['a', 'Jules'], ['b', 'Cam'], ['c', 'Rae']]) {
    const joined = join(game, id, name);
    if ('game' in joined) game = joined.game;
  }
  let now = 0;
  if (key !== 'lobby') {
    game = start(game, key === 'draw' ? [] : builtinItems(settings.decks), now);
    if (key !== 'draw') {
      game = step(game, now += 1000);
      game = step(game, now += 1000);
      game = guess(game, 'b', game.items[0].answer, now).game;
      if (key === 'paused') game = pause(game, now);
      if (key === 'roundEnd' || key === 'over') {
        for (let i = 0; i < 3; i++) game = step(game, now += 1000);
        if (key === 'over') while (game.phase !== 'over') game = step(game, now += 1000);
      }
    }
  }
  return phone ? phoneView(game, now, pid) : hostView(game, now);
}
