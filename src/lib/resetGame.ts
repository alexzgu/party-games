import { GAMES } from '../app.config';
import { bigStore } from './bigStore';

type Host = { close(): void } | { end(): void };
const hosts = import.meta.glob<{ host: Host }>('../games/*/host.svelte.ts');

/** Stop live players and timers before draining saved writes. Only game prefixes are resettable. */
export async function resetGame(game: string) {
  if (!GAMES.some(g => g.id === game)) return;
  const load = hosts[`../games/${game}/host.svelte.ts`];
  try {
    if (load) {
      const { host } = await load();
      if ('close' in host) host.close();
      else host.end();
    }
  } catch { /* a stale chunk must not prevent clearing saved progress */ }
  await bigStore.clearPrefix(game + ':');
}
