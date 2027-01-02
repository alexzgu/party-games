// What's new (#/new), newest first. For players: a few short, plain lines each, then the finer
// points under "Nerdy details". Everything here is public: no addresses, no keys or how to get
// one, no limits worth testing, no names of people, nothing about a weakness.
// A new entry also needs NEWS in newsLatest.ts; AGENTS.md says how to write one.
import { APP, gameName as g, type GameId } from '../app.config';

export interface NewsEntry {
  /** The day it went live, "2026-12-25"; a second one that day ends in "-2". */
  id: string;
  title: string;
  /** Emoji and one short line. */
  lines: [emoji: string, text: string][];
  /** Games with a button to try them. */
  play?: GameId[];
  /** The closed part, for the curious. */
  nerdy: string[];
}

export const NEWS_LIST: NewsEntry[] = [
  {
    id: '2027-01-02-2',
    title: '3D Mahjong board, guide & music',
    lines: [
      ['🀄', '3D board or Compact view, plus tile-match highlights.'],
      ['📖', 'New visual Winning Hands & Fan guide right at the table.'],
      ['🎶', '4 Chinese music tracks, parlour chatter & tabbed audio mixer.'],
      ['🧙', `Beginner move hints and a live Fizzwick ${g('mahjong')} coach.`],
    ],
    play: ['mahjong'],
    nerdy: [
      `${g('mahjong')} adds a 2.5D perspective 3D Board and a flat Compact toggle (per device), plus tuned landscape and portrait layouts for phones, tablets, and rotated screens.`,
      'Selecting a tile in your rack highlights every visible matching copy across discard rivers and exposed melds to help read the table at a glance.',
      'A new visual Winning Hands & Fan guide renders miniature tile examples across Basics, 1–7 Fan, and Limit (13) hands, alongside a unified 4-tab Audio & Helpers popup.',
      'Four procedural Chinese music tracks — Neon Kowloon, Dragon Drum, Teahouse Chill, and Crowded Parlour — mix live parlour chatter, duck under callouts, and keep 34-tile voices clean.',
      'The optional Best-Tile Advisor reads only visible tiles, and Fizzwick answers mid-match questions, live waits, and Hong Kong rules offline.',
    ],
  },
  {
    id: '2027-01-02',
    title: 'Mahjong glow-up & cut-ins',
    lines: [
      ['🀄', `${g('mahjong')} gets a felt table, flying tiles, and drag-to-sort.`],
      ['💥', 'Dramatic speed-line cut-ins flash your emoji on Pong, Gong & wins.'],
      ['🎙️', 'Record your own voice callouts — or chill to ambient teahouse music.'],
    ],
    play: ['mahjong'],
    nerdy: [
      `${g('mahjong')} now sits on the shared felt table with per-seat discard rivers, a floating claim bar, and an Auto-sort toggle (drag tiles anywhere when off, newest tile on the right).`,
      'Voice callouts dropped the button beeps in favor of cleaner voices, optional custom recordings (or uploaded clips), and toggleable teahouse background music that ducks while someone calls.',
      'Rooms now keep their 4-letter join listing working smoothly after a host handover, warm up relay connections earlier, and Fizzwick understands more Mahjong nicknames.',
    ],
  },
  {
    id: '2026-12-31',
    title: 'Hong Kong Mahjong',
    lines: [
      ['🀄', `New: ${g('mahjong')} — draw, meld, and call Mahjong first.`],
      ['🗣️', 'Switch on Cantonese (廣東話) or English voice callouts anytime.'],
      ['🤖', 'Play with 1 to 4 phones — empty seats auto-fill with bots.'],
    ],
    play: ['mahjong', 'big2', 'holdem'],
    nerdy: [
      `${g('mahjong')} plays Hong Kong Old Style with 136 tiles, Chow/Pong/Kong claims, and full Fan scoring from 0-Fan Chicken Hand up to 13-Fan Limit hands.`,
      'Toggle tile corner labels and Tenpai (叫糊) hints in Settings, and pick 1, 4 or 8 hands with 0, 1 or 3 minimum Fan.',
      'Every player can customize their own phone’s voice callouts (Off, English, Cantonese, or Both) with speed, pitch and instant test buttons.',
    ],
  },
  {
    id: '2026-12-30-2',
    title: 'Faster rooms, lighter app',
    lines: [
      ['🔑', 'Type any 4-letter code on Home to jump right into the room.'],
      ['🔀', 'Hosts can switch the whole room to a new game in one tap.'],
      ['⚡', '85% lighter first install, plus a save-all-offline button.'],
      ['🔍', 'Search games by name, mix genres, and play wild 8s in one tap.'],
    ],
    play: ['raid', 'eights', 'trivia', 'who'],
    nerdy: [
      'Joining a room no longer makes you hunt through 18 games first — enter the 4-letter code and go straight in.',
      'From Host controls, Switch game moves every seated player and spectator into the next room game under the same code.',
      'Games now cache themselves as you play instead of downloading everything up front; tap Download all for offline in Settings anytime.',
      `${g('snark')} now carries custom packs across host handovers, ${g('eights')} plays wild 8s on suit tap, and live combat buttons stay snappy.`,
      'Popups respect Android Back, Fizzwick steps clear of drawing pads, and rooms check for app version mismatches.',
    ],
  },
  {
    id: '2026-12-30',
    title: 'Raid Night, Last Card & packs',
    lines: [
      ['🐉', `New: ${g('raid')} — team up on your phones to beat the boss.`],
      ['🎱', `New: ${g('eights')} — match suit or rank, play 8s to switch.`],
      ['📦', 'Six fresh built-in packs across five party games.'],
    ],
    play: ['raid', 'eights', 'likely', 'salad'],
    nerdy: [
      `${g('raid')} is co-op for 1 to 10 phones: pick Striker, Tank or Medic, parry boss charges, smash weak spots, and revive fallen teammates across 3 bosses.`,
      `${g('eights')} plays 2 to 8 phones on the shared card table with wild 8s, optional stackable +2s, Skips and Reverses, plus Easy and Hard bots.`,
      `Six new built-in packs: Night Out & Main Character (${g('likely')}), Everyday Life (${g('salad')}), Daily Chaos (${g('quick')}), Wild Cards (${g('rather')}) and World Mix (${g('trivia')}).`,
    ],
  },
  {
    id: '2026-12-29',
    title: 'Who’s That? & fresh packs',
    lines: [
      ['🥸', `New game: ${g('who')} — narrow down the mystery face.`],
      ['📷', 'Play built-in faces or your own photo albums, solo or 2P.'],
      ['📦', 'Four new built-in packs across three classic games.'],
      ['🧙', 'Fizzwick keeps his corner when you unfold a folding phone.'],
    ],
    play: ['who', 'dial', 'rather', 'trivia'],
    nerdy: [
      `${g('who')} plays solo against an Easy or Hard bot, pass-and-play on one phone, or on two linked phones.`,
      'Bring any My Photos album with 12+ photos into pass-and-play or two-phone games; thumbnails travel straight between the two phones.',
      `Four fresh packs: two for ${g('dial')}, one for ${g('rather')}, and one for ${g('trivia')}.`,
      'Fizzwick now keeps his relative corner when unfolding a folding phone, alongside a fresh sweep of fixes across rooms, card tables, and arcade games.',
    ],
  },
  {
    id: '2026-12-26',
    title: 'A new brain for the wizard',
    lines: [
      ['🧠', 'Fizzwick can think with Google’s Gemini too.'],
      ['🔀', 'Pick his brain in Settings, under Wizard. Or leave it on Auto.'],
    ],
    nerdy: [
      'It sits next to Claude and ChatGPT. If the one he’s using is busy, Auto lets him try another.',
      'Got your own Gemini key? Paste it in Settings. It stays on your device.',
      'Google may read what you send on a free key, so keep secrets out of it. Settings has the details.',
      'Checking facts on the web still goes through Claude or ChatGPT.',
      'Fixed: the boxes for pasting a key had shrunk to a sliver. Now you can see what you’re doing.',
    ],
  },
  {
    id: '2026-12-25-9',
    title: 'The wizard is in the house',
    lines: [
      ['🧙', 'Fizzwick floats on every page now. Drag him anywhere.'],
      ['👆', 'Lost? Tap “What’s this?”, then tap anything. He’ll explain.'],
      ['💬', 'Tell him what to do: “start Snake”, “bigger text”.'],
      ['🫥', 'Too much wizard? Move him to the top bar, or turn him off.'],
    ],
    nerdy: [
      'While “What’s this?” is on, nothing you tap gets pressed. Like what you hear? “Press it” does it for you.',
      'Ask for a pack (“make a Heads Down. pack about 90s cartoons, 60 words”) and he fills in the form. You press the button.',
      'He opens games and pages, finds the rules, picks a game for you, and changes sound, vibration, colors, text size and more. Small changes have an Undo.',
      'He asks first if going somewhere would leave a page with something unfinished.',
      'All of this works offline, for everyone. Writing packs still takes his full attention and the internet.',
      'He steps aside while an arcade game runs, and never floats over a word on your forehead.',
      'Settings, Wizard: Bubble, Top bar or Off.',
    ],
  },
  {
    id: '2026-12-25-8',
    title: 'Elbow room',
    lines: [
      ['↕️', `Sharing a phone in ${g('snake')} or ${g('cross')}? Take an end each.`],
      ['🙃', 'Your friend’s arrows face your friend. No more tangled thumbs.'],
      ['⌨️', 'On a computer, just use the keys. The arrow buttons moved out.'],
    ],
    play: ['snake', 'cross', 'pong'],
    nerdy: [
      'Lay the phone or tablet flat between you. Each end has its own arrows, name and score, turned to face its player.',
      'Holding a phone sideways puts one player on the left and one on the right.',
      'Back hides while two of you are playing, so a stray thumb cannot end the game. Pause brings it back.',
      'Miss the arrow buttons on your computer? “Show arrow buttons” is under the board.',
      `${g('snake')}: the start menu fits small phones again, Join button and all.`,
    ],
  },
  {
    id: '2026-12-25-7',
    title: 'The show must go on',
    lines: [
      ['👑', 'Host has to go? The next player takes over. The game goes on.'],
      ['🙋', 'The host plays too, on their own phone, in every room game.'],
      ['🖼️', `${g('reveal')}: the picture is on every phone now.`],
      ['🥊', `${g('brawl')} fighters charge in. ${g('sketch')} redraws itself.`],
      ['📳', 'Your phone buzzes when it’s your turn.'],
      ['🧠', 'Seven new packs. Yes, one is about laundry.'],
    ],
    play: ['quiz', 'brawl', 'reveal'],
    nerdy: [
      'If the host’s phone dies or closes the game, the next player’s phone picks the room up after about 15 seconds: same code, same scores.',
      'Leaving early? “Pass host” hands the room over at once. A host who comes back later joins as a player, in their old seat.',
      `${g('reveal')}: your own photos stay on your phone unless you switch on sharing them with the room.`,
      `${g('brawl')} votes drop one at a time, with the voters’ names. ${g('sketch')} album pages turn, and each drawing draws itself again.`,
      'Points you win pop up big on your phone, and a stamp shows when your answer has gone in.',
      `${g('holdem')}: the blinds now double every 5 hands, so somebody wins before sunrise. Change it or turn it off in Settings.`,
      `New ${g('quiz')} packs: Food Fight, Movie Night, Back to School and Turn It Up.`,
      `Also new: Round Two (${g('trivia')}), Adulting (${g('taboo')}) and Group Trip (${g('likely')}).`,
      'Pack pages are calmer: short lists drop the search and sort buttons, and tiles or list moved into the sort menu.',
      'Missed an update? The megaphone on the main menu keeps them all.',
      'Settings: the tilt options are tucked away until you need them.',
    ],
  },
  {
    id: '2026-12-25-6',
    title: 'Less typing, more playing',
    lines: [
      ['👥', '“How many?” Tap 6, see only games for 6.'],
      ['✍️', 'Type your friends’ names once. Four games share the list.'],
      ['📱', 'Scan, tap Join, done. Joining is quicker.'],
      ['🧙', 'Fizzwick talks now. Tap an idea and let him cook.'],
      ['🏆', 'Bigger sounds, squishier buttons, a proper trophy.'],
    ],
    play: ['quick', 'snark', 'rather'],
    nerdy: [
      '“How many?” is on the main menu and the Games page. It also narrows the random game, and resets when you close the app.',
      `${g('gibberish')}, ${g('quick')}, ${g('odd')} and ${g('copycat')} share one list of players. Someone went home? Take them off; one tap brings them back.`,
      'Every game on your own phones has the same Join screen, and it remembers the name you typed last.',
      'If your phone locked or lost the Wi-Fi for a moment, it gets back into the game sooner.',
      'Making a pack: the options fold into one line, and you can ask for funnier, easier or harder with a tap.',
      'Each answer or vote plays a note, higher every time, and the last five seconds tick.',
      'Final scores come in from last place up.',
    ],
  },
  {
    id: '2026-12-25-5',
    title: 'Paddles and patience',
    lines: [
      ['🏓', `New: ${g('pong')}. One phone, two ends, no mercy.`],
      ['♣️', `New: ${g('solitaire')}. For when nobody texts back.`],
      ['🃏', `${g('big2')}: win the deal, win points. More is better now.`],
      ['💾', `${g('copycat')} and ${g('sweet')} wait for you if you leave.`],
    ],
    play: ['pong', 'solitaire', 'big2'],
    nerdy: [
      `${g('pong')}: first to 7 against a friend or a bot. Hit the ball with the edge of your paddle for a sharp angle.`,
      `${g('solitaire')}: tap or drag, undo as much as you like, turn one card or three. Leave and your game is still there.`,
      `${g('big2')}: whoever goes out gets a point for each card the others hold, double from 10 cards, triple for all 13.`,
      `Why? Points used to count against you, and it looked like holding cards was the goal.`,
      `${g('copycat')} and ${g('sweet')} games survive closing the app, switching apps and reloading.`,
    ],
  },
  {
    id: '2026-12-25-4',
    title: 'Monkey see, monkey tap',
    lines: [
      ['🐱', `New: ${g('copycat')}. Tap the pattern, add one, pass it on.`],
      ['🍬', `New: ${g('sweet')}. Swap sweets. Lose an hour.`],
      ['🃏', 'Cards slide out of your hand now. Chips and spoons fly too.'],
      ['🤖', 'Bots too good? Set them to Easy.'],
    ],
    play: ['copycat', 'sweet', 'big2'],
    nerdy: [
      `${g('copycat')}: 2 to 12 players on one phone, or solo. Each pad has its own shape and note, so you can learn it by ear.`,
      `Too hard? Give everyone up to 3 lives, or have the phone play the pattern before every turn.`,
      `${g('sweet')}: 25 moves, 90 seconds, or a duel where two of you take turns on one board.`,
      'Line up four for an arrow, an L or T for a sparkler, five for a rainbow. Swap two of those and stand back.',
      'In the card games, everything moves from where it was: a hand, a seat, the pile or the pot.',
      `${g('big2')}, ${g('fish')} and ${g('holdem')} have bigger, clearer buttons for your move.`,
      `Easy and Hard bots: ${g('big2')}, ${g('fish')}, ${g('holdem')}, ${g('spoons')} and ${g('trivia')}. Add a bot and the choice appears.`,
      'Every game played in a room now has the folding host strip, with Resume always in reach.',
    ],
  },
  {
    id: '2026-12-25-3',
    title: 'Pull up a chair',
    lines: [
      ['🃏', 'The card games have real tables now. Cards fly. Chips clink.'],
      ['🔊', 'Turn the sound on: shuffles, slaps and one dramatic spoon.'],
      ['👑', 'Hosting and playing? Fold the host buttons away.'],
      ['🔔', 'New version? You get asked first. You can say no.'],
    ],
    play: ['big2', 'fish', 'holdem', 'spoons'],
    nerdy: [
      `New tables for ${g('big2')}, ${g('fish')}, ${g('holdem')} and ${g('spoons')}: everyone sits round the cloth with their cards, chips or spoons.`,
      `${g('big2')}: the cards you just beat stay in a pile under yours.`,
      `${g('fish')}: tap a player at the table to ask them.`,
      `${g('holdem')}: at the showdown, cards turn over in front of each player on the big screen.`,
      'Every move has its own sound. On your own phone, other players\' moves are quieter than yours.',
      'The host buttons sit in a gold strip of their own. Tap "Host" to fold or open it; your device remembers.',
      'The update question shows the version you have and the new one. Say no and you stay on yours, even after closing the app.',
      'Tired of being asked? Settings, Device: "Tell me about updates". You can update from there whenever you like.',
    ],
  },
  {
    id: '2026-12-25-2',
    title: 'Up, up and splat',
    lines: [
      ['🦆', `${g('cross')} never ends now. Climb till you get squished.`],
      ['📱', `${g('cross')} and ${g('snake')} for 2, each on your own phone.`],
      ['💀', 'Playing together? One of you dies, the other keeps going.'],
      ['🃏', `${g('hand')}: bigger hands, more judges, or no judge at all.`],
    ],
    play: ['cross', 'snake', 'hand'],
    nerdy: [
      `${g('cross')}: every row is a point, the screen climbs behind you, and cars, logs and trains speed up the higher you get.`,
      'Together adds both climbs. In Versus the higher duck wins, so the last one standing still has to climb past the other.',
      'For a phone each, tap "A phone each" and let your friend scan the code. Sharing one phone still works.',
      `In ${g('cross')} each phone runs its own duck, so your hops never wait for the connection.`,
      `${g('hand')} settings: 7 to 15 cards in hand, up to 3 answers per prompt, one to three judges or everyone votes.`,
      `Also in ${g('hand')}: swap a few cards for free each round, and let the winner judge next.`,
    ],
  },
  {
    id: '2026-12-25',
    title: 'The Christmas drop',
    lines: [
      ['🦆', `New game: ${g('cross')}. Cross the road. Don't get squished.`],
      ['🐍', `${g('snake')} for 2 players. Team up or fight.`],
      ['🎲', `Tap the picture next to "${APP.name}" for a random game.`],
      ['😎', 'Everyone gets an emoji. Change yours in Settings.'],
      ['🤖', 'The card bots got good. Sorry.'],
      ['🎄', 'The main menu is dressed up for the holidays.'],
    ],
    play: ['cross', 'snake'],
    nerdy: [
      `${g('cross')} has Solo, Together (rescue your friend) and Versus (first to 5 crossings). Traffic speeds up as you go.`,
      `The bots in ${g('holdem')} and ${g('big2')} play to win now.`,
      `${g('snake')} now glides between squares instead of jumping, and two-player games run on one phone with separate arrows.`,
      'Community packs open on "For you": packs you do not have come first and near-copies go lower. The sorting happens on your phone, and nothing about your own packs is sent.',
      'Search in Community forgives typos.',
      'Pack covers you design now travel with the pack when you share or export it. Photos never do.',
      'You can add pictures to many cards at once by pasting links.',
      'Rooms show what each player joined on: phone, tablet, computer or TV.',
      'Hold a button to see what it does. Deleting a pack now takes a long press.',
      'Fixed: a phone that switched rooms could get stuck as if it had already played.',
      'Not feeling festive? Settings, Display, "Festive main menu".',
    ],
  },
  {
    id: '2026-12-23',
    title: 'Less hunting around',
    lines: [
      ['🚪', 'Join room is right on the main menu.'],
      ['🕹️', 'Recent brings back the games you just played.'],
      ['📜', 'Open a game straight from History.'],
      ['🎨', 'Fizzwick picks emoji that fit your pack.'],
    ],
    nerdy: [
      'Settings is split into tabs: Play, Display, Wizard and Device.',
      'Pack covers show their colors properly again.',
      'Fixes for private packs, room controls and updating while offline.',
    ],
  },
  {
    id: '2026-12-11',
    title: 'Just watching',
    lines: [
      ['👀', 'Watch any room game without playing.'],
      ['📱', 'Run the game from a phone, not just the big screen.'],
      ['📦', 'Move packs in and out as files or plain text.'],
    ],
    nerdy: [
      'All 13 room games take spectators. They see the public screen and never a hand.',
      'The player who has been in the room longest gets the controls, and they pass on when that player leaves.',
      'Export as JSON, CSV or Markdown. Import also reads tables and simple lists.',
      'The app starts with less to download: each game loads its own packs when you open it.',
    ],
  },
  {
    id: '2026-12-09',
    title: 'Three new games',
    lines: [
      ['🥄', `${g('spoons')}: get four of a kind, grab a spoon.`],
      ['🖼️', `${g('reveal')}: guess it before it's clear.`],
      ['🐍', `${g('snake')}: you know this one.`],
      ['👆', 'Every game has a Quick look: 3 steps and you get it.'],
    ],
    play: ['spoons', 'reveal'],
    nerdy: [
      `${g('spoons')} is for 3 to 8 phones. Everyone passes a card at the same moment.`,
      `${g('reveal')} can use your own photo albums. They stay on your device.`,
      `${g('forehead')} cards can have pictures, also kept on your device.`,
      `Fact-check in the ${g('trivia')} and ${g('quiz')} editors points out answers worth a second look.`,
    ],
  },
  {
    id: '2026-12-05',
    title: 'Poker night',
    lines: [
      ['♦️', `New game: ${g('holdem')}. Bet, bluff, cry.`],
      ['🙋', 'In card games, the host can play too.'],
      ['🗂️', 'The main menu sorts games into groups.'],
    ],
    play: ['holdem'],
    nerdy: [
      `Hosts can take a seat in ${g('holdem')}, ${g('big2')} and ${g('fish')}. If the host player leaves, someone else gets the controls.`,
      'Packs can have cover pictures.',
      'New games start with the timers and options you usually pick. You can turn that off in Settings.',
      `${g('forehead')} turns the right way on folding phones.`,
    ],
  },
  {
    id: '2026-11-28',
    title: 'Point at your friends',
    lines: [
      ['👉', `New game: ${g('likely')}. Expose each other.`],
      ['♠️', `New game: ${g('big2')}. Dump your cards first.`],
      ['🔁', "Remake turns one game's pack into another's."],
      ['🔒', 'Flip on Private to keep a pack out of Community.'],
    ],
    play: ['likely', 'big2'],
    nerdy: [
      `${g('likely')} shows how many votes each player got, never who voted for whom.`,
      'Before a pack is shared you see exactly what goes: the username, the description and how many cards.',
      'Ask Fizzwick to fix just the cards you mark, then compare old and new.',
      'Small text and Compact spacing became the default look. Both can be changed in Settings.',
      'Lost connection or switched phones? You can get your seat back.',
    ],
  },
  {
    id: '2026-11-25',
    title: `We are ${APP.name} now`,
    lines: [
      ['🎲', 'New name. We used to be Jerk Box.'],
      ['🔎', 'Text too big or too small? Fix it in Settings.'],
      ['🧙', 'Tell Fizzwick what to change and he redoes the pack.'],
      ['✅', 'Games only use the packs you ticked.'],
    ],
    nerdy: [
      'If your packs are too small for the room, the game asks before borrowing cards from another pack.',
      'Screens the whole room reads keep their big text, whatever size your phone uses.',
      `${g('rather')} plays on one phone with a show of hands, or on everyone's own.`,
      'Pack files saved under the old name still open.',
    ],
  },
  {
    id: '2026-11-24',
    title: 'Four new games',
    lines: [
      ['🤔', `${g('rather')}: pick a side, defend it.`],
      ['🎣', `${g('fish')}: got any sevens?`],
      ['🤓', `${g('trivia')}: fastest right answer wins.`],
      ['🕵️', `${g('odd')}: one of you is faking it.`],
    ],
    play: ['rather', 'fish', 'trivia', 'odd'],
    nerdy: [
      `${g('trivia')}: a right answer is worth 500 points, plus up to 500 for speed.`,
      `${g('odd')} plays your ${g('forehead')} packs.`,
      'Sort the full game list and make your own categories.',
    ],
  },
  {
    id: '2026-11-22',
    title: 'Draw badly, win anyway',
    lines: [
      ['✏️', `New game: ${g('sketch')}. Draw it, guess it, ruin it.`],
      ['🃏', `New game: ${g('hand')}. Funniest card wins.`],
      ['🌍', 'Community: grab packs other people made.'],
      ['🤖', 'Not enough people? Add bots.'],
    ],
    play: ['sketch', 'hand'],
    nerdy: [
      `${g('sketch')} has two ways to play: Draw & guess, and Telephone.`,
      'Star the Community packs you like and hide the ones you have or skipped.',
      'More games fit a phone turned on its side.',
    ],
  },
  {
    id: '2026-11-20',
    title: 'Everyone on their phone',
    lines: [
      ['🥊', `New game: ${g('brawl')}. Your drawings fight.`],
      ['🥗', `New game: ${g('salad')}. Clues, but the words are terrible.`],
      ['🧙', 'Meet Fizzwick, the wizard who writes packs for you.'],
      ['🤯', `Tilting in ${g('forehead')} works way better.`],
    ],
    play: ['brawl', 'salad'],
    nerdy: [
      "Scan the host's QR code to join a room. No accounts, nothing to install.",
      `${g('forehead')} reads the phone's motion sensors to tell a real tilt from a wobble. Calibrate tilt in Settings tunes it to you.`,
      'Packs can be saved to a file and opened on another phone.',
    ],
  },
  {
    id: '2026-11-19',
    title: 'Four more games',
    lines: [
      ['🧠', `${g('quiz')}: a quiz board for teams.`],
      ['🤐', `${g('taboo')}: describe it without THOSE words.`],
      ['🥶', `${g('quick')}: name 3. Hurry.`],
      ['🦈', `${g('snark')}: funniest answer wins.`],
    ],
    play: ['quiz', 'taboo', 'quick', 'snark'],
    nerdy: ['Added light mode, History, and search on every pack list.', 'Paste a list of words to make your own pack.'],
  },
  {
    id: '2026-11-18',
    title: 'Day one',
    lines: [
      ['🎉', `It starts: ${g('forehead')}, ${g('dial')} and ${g('gibberish')}.`],
      ['📴', 'Works with no internet once it has loaded.'],
    ],
    nerdy: ['It is a website you can add to your home screen like an app. No app store needed.'],
  },
];
