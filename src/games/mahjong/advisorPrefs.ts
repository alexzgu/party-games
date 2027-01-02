// Per-player preference for the Hong Kong Mahjong Beginner Best-Tile Advisor.
// Stored under `hr:mahjong:advisor` via shared storage helpers.
import { load, save } from '../../lib/storage';

export interface AdvisorPrefs {
  enabled: boolean;
}

const KEY = 'mahjong:advisor';

export const DEFAULT_ADVISOR: AdvisorPrefs = {
  enabled: false,
};

function sanitize(raw: Partial<AdvisorPrefs>): AdvisorPrefs {
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_ADVISOR.enabled,
  };
}

const listeners = new Set<(prefs: AdvisorPrefs) => void>();

export function loadAdvisorPrefs(): AdvisorPrefs {
  return sanitize(load<Partial<AdvisorPrefs>>(KEY, {}));
}

export function saveAdvisorPrefs(next: Partial<AdvisorPrefs>): AdvisorPrefs {
  const merged = sanitize({ ...loadAdvisorPrefs(), ...next });
  save(KEY, merged);
  for (const fn of listeners) {
    try {
      fn(merged);
    } catch {
      /* ignore subscriber errors */
    }
  }
  return merged;
}

/** Subscribes to per-device advisor preference updates so lobby, settings and table UI stay in sync. */
export function subscribeAdvisor(fn: (prefs: AdvisorPrefs) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
