// "What's this?": what Fizzwick says about the thing a player tapped. Most buttons carry a hint
// already (`data-tip`); the rest is worked out from what the thing is and what it says.
import { GAMES } from '../../app.config';
import { fold } from '../gamePicker';

/** What the page knows about a tapped thing (FizzPoint.svelte reads it off the screen). */
export interface Seen {
  kind: 'button' | 'link' | 'choice' | 'switch' | 'tab' | 'field' | 'board' | 'text';
  name: string;
  tip?: string;
  /** A choice's row ("Text size"). */
  group?: string;
  on?: boolean;
  off?: boolean;
}

/** Buttons that say the same thing everywhere and carry no hint of their own. */
const KNOWN: Record<string, string> = {
  back: 'Takes you back to the page before.', close: 'Closes this.', cancel: 'Never mind: nothing changes.', done: 'You’re finished here.',
  play: 'Starts the game.', start: 'Starts the game.', 'start game': 'Starts the game.', 'play again': 'Another go, same settings.',
  pause: 'Stops the game for a moment. Nothing is lost.', resume: 'Carries on where you paused.', restart: 'Starts over from the beginning.',
  next: 'On to the next one.', skip: 'Skips this one.', undo: 'Takes back the last thing you did.', save: 'Keeps what you’ve done.',
  delete: 'Removes it. It asks first.', edit: 'Lets you change it.', 'how to play': 'The rules, with pictures.', 'join room': 'Got a friend’s room code? Start here.',
  recent: 'The games you opened last.', 'change mode': 'Back to the choices before the game.', host: 'Extra buttons for whoever runs the room.',
  hint: 'Shows a move you can make.', finish: 'Wraps up the rest for you.',
};

const strip = (s: string): string => fold(s).replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
const stop = (s: string): string => (/[.!?…]$/.test(s) ? s : `${s}.`);

export function explain(s: Seen): string {
  const tip = s.tip ? stop(s.tip) : '';
  const known = KNOWN[strip(s.name)];
  let say = '';
  switch (s.kind) {
    case 'choice': say = [tip, s.group ? `One of the choices for ${s.group.toLowerCase()}.` : 'Pick one of these.', s.on ? 'It’s the one chosen now.' : 'Tap to choose it.'].filter(Boolean).join(' '); break;
    case 'switch': say = [tip, s.on ? 'It’s on now; a tap turns it off.' : 'It’s off now; a tap turns it on.'].filter(Boolean).join(' '); break;
    case 'tab': say = tip || (s.on ? 'You’re looking at this part now.' : 'Shows another part of this page.'); break;
    case 'field': say = tip || 'Type in here.'; break;
    case 'board': say = 'This is where the game happens.'; break;
    case 'text': say = 'Just something to read. Try a button.'; break;
    default: say = tip || known || (s.name ? `It does what it says: “${s.name}”.` : 'A button. Even I’m not sure about this one.');
  }
  return s.off ? `${say} It’s asleep right now: something else has to happen first.` : say;
}

/** What the page itself is, for his greeting and for taps that hit nothing. */
export function aboutPage(path: string): string {
  const [first = '', sub] = path.split('/').filter(Boolean);
  const game = GAMES.find((g) => g.id === first);
  if (game) {
    if (sub === 'make' || sub === 'new') return `Here you make your own pack for ${game.name}.`;
    if (sub === 'join') return `Here you join a friend’s ${game.name} room.`;
    return `This is ${game.name}. ${stop(game.description)} For ${game.players} ${game.players === '1' ? 'player' : 'players'}.`;
  }
  return {
    games: 'Every game, in one list.', settings: 'Sound, colors, text size and me.', history: 'Who won what, on this device.',
    new: 'What changed in every update.', community: 'Packs other players made.',
  }[first] ?? 'The main menu. Tap a game to open it.';
}
