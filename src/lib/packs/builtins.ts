// The registry stays light until a game module registers its built-in packs.
const packsByGame = new Map<string, readonly unknown[]>();

export function registerBuiltins<T>(game: string, packs: readonly T[]): void {
  packsByGame.set(game, packs);
}

export function hasBuiltins(game: string): boolean {
  return packsByGame.has(game);
}

export function builtinsNow<T>(game: string): readonly T[] {
  const packs = packsByGame.get(game);
  if (!packs) throw new Error(`built-in ${game} packs not loaded`);
  return packs as readonly T[];
}

const LOADERS: Record<string, () => Promise<unknown>> = {
  forehead: () => import('./forehead'),
  dial: () => import('./dial'),
  gibberish: () => import('./gibberish'),
  quiz: () => import('./quiz'),
  taboo: () => import('./taboo'),
  quick: () => import('./quick'),
  snark: () => import('./snark'),
  salad: () => import('./salad'),
  brawl: () => import('./brawl'),
  sketch: () => import('./sketch'),
  hand: () => import('./hand'),
  rather: () => import('./rather'),
  likely: () => import('./likely'),
  trivia: () => import('./trivia'),
};

export async function ensureBuiltins(game: string): Promise<void> {
  if (!hasBuiltins(game) && Object.hasOwn(LOADERS, game)) await LOADERS[game]();
}
